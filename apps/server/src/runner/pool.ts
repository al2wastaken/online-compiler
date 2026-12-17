import type Docker from 'dockerode';
import type { RunnerSettings } from './types';

/** Runner'ın oluşturduğu her konteynerde bulunan etiket; sunucu açılırken artakalanlar bununla bulunup silinir. */
export const MANAGED_LABEL = 'oc.managed';

interface IdleContainer {
  container: Docker.Container;
  createdAt: number;
}

/**
 * Isıtılmış konteyner havuzu. Her (imaj, bellek) çifti için önceden oluşturulmuş ve başlatılmış, içinde yalnızca
 * "sleep" çalışan konteynerler bekletilir; çalıştırma isteği bunlardan birini alır, iş bitince konteyner SİLİNİR.
 * Bir konteyner asla iki çalıştırmada kullanılmaz (bir kullanıcının izi diğerine kalmasın).
 *
 * Konteynerin ana süreci "sleep <ömür>" olduğu için sunucu çökse bile konteyner ömrü dolunca kendiliğinden durur ve
 * AutoRemove ile silinir.
 */
export class ContainerPool {
  private readonly idle = new Map<string, IdleContainer[]>();
  private readonly filling = new Map<string, number>();
  private readonly known = new Map<string, { image: string; memoryBytes: number }>();
  private readonly timer: NodeJS.Timeout;
  private closed = false;

  constructor(
    private readonly docker: Docker,
    private readonly settings: RunnerSettings,
  ) {
    this.timer = setInterval(() => void this.recycle(), 30_000);
    this.timer.unref();
  }

  /** Konteynerin ömrü: havuzda bekleme + en uzun iş + pay. */
  private get lifetimeSeconds(): number {
    const s = this.settings;
    return s.poolMaxIdleSeconds + s.compileTimeoutSeconds + s.interactiveTimeoutSeconds + 120;
  }

  /** Havuzdan hazır bir konteyner alır; yoksa yenisini oluşturur. Havuz arka planda yeniden doldurulur. */
  async take(image: string, memoryBytes: number): Promise<Docker.Container> {
    const key = `${image}|${memoryBytes}`;
    this.known.set(key, { image, memoryBytes });
    const list = this.idle.get(key) ?? [];
    const maxAge = this.settings.poolMaxIdleSeconds * 1000;
    let entry: IdleContainer | undefined;
    while ((entry = list.shift())) {
      if (Date.now() - entry.createdAt < maxAge) break;
      void this.remove(entry.container);
    }
    void this.fill(key);
    if (entry) return entry.container;
    return this.create(image, memoryBytes);
  }

  /** Kullanılmış konteyneri siler (beklemeden; hata olursa yutulur). */
  discard(container: Docker.Container): void {
    void this.remove(container);
  }

  /** Verilen imajlar için havuzu önceden doldurur (sunucu açılışında). */
  warm(targets: Array<{ image: string; memoryBytes: number }>): Promise<void> {
    const jobs = targets.map(({ image, memoryBytes }) => {
      const key = `${image}|${memoryBytes}`;
      this.known.set(key, { image, memoryBytes });
      return this.fill(key);
    });
    return Promise.all(jobs).then(() => undefined);
  }

  /** Önceki sunucu sürecinden kalmış konteynerleri siler. */
  async removeLeftovers(): Promise<number> {
    const list = await this.docker.listContainers({ all: true, filters: { label: [`${MANAGED_LABEL}=1`] } });
    await Promise.all(list.map((info) => this.remove(this.docker.getContainer(info.Id))));
    return list.length;
  }

  async close(): Promise<void> {
    this.closed = true;
    clearInterval(this.timer);
    const all = [...this.idle.values()].flat();
    this.idle.clear();
    await Promise.all(all.map((entry) => this.remove(entry.container)));
  }

  /** Güvenlik ayarlarıyla yeni bir konteyner oluşturup başlatır. */
  async create(image: string, memoryBytes: number): Promise<Docker.Container> {
    const s = this.settings;
    const container = await this.docker.createContainer({
      Image: image,
      Cmd: ['sleep', String(this.lifetimeSeconds)],
      User: s.containerUser,
      WorkingDir: '/code', // "veri.txt" gibi göreli yollar workspace dosyalarını bulsun
      Env: ['HOME=/tmp'],
      Labels: { [MANAGED_LABEL]: '1' },
      NetworkDisabled: true,
      HostConfig: {
        AutoRemove: true,
        NetworkMode: 'none',
        Memory: memoryBytes,
        MemorySwap: memoryBytes, // swap yok
        NanoCpus: Math.round(s.cpus * 1e9),
        PidsLimit: s.pidsLimit,
        CapDrop: ['ALL'],
        SecurityOpt: ['no-new-privileges'],
        ReadonlyRootfs: true,
        // /code: workspace dosyaları. Kullanıcı programı buraya dosya yazabilir/değiştirebilir (en fazla 4 MB);
        // program bitince okunur ve kullanıcıya "Uygula / Yok say" diye sorulur. Kök dosya sistemi salt okunur kalır.
        // /build derleme çıktısıdır ve çalıştırılabilir olmalıdır. Hepsi bellekte, konteynerle birlikte yok olur.
        Tmpfs: {
          '/tmp': 'rw,nosuid,nodev,size=64m',
          '/code': 'rw,nosuid,nodev,noexec,size=4m,mode=1777',
          '/build': 'rw,nosuid,nodev,exec,size=128m,mode=1777',
          '/out': 'rw,nosuid,nodev,noexec,size=32m,mode=1777',
        },
        Ulimits: [{ Name: 'fsize', Soft: s.maxFileSizeBytes, Hard: s.maxFileSizeBytes }],
        LogConfig: { Type: 'none', Config: {} },
        ...(s.runtime ? { Runtime: s.runtime } : {}),
      },
    });
    try {
      await container.start();
    } catch (error) {
      void this.remove(container);
      throw error;
    }
    return container;
  }

  private async fill(key: string): Promise<void> {
    const target = this.known.get(key);
    if (!target || this.closed || this.settings.poolSize <= 0) return;
    const list = this.idle.get(key) ?? [];
    this.idle.set(key, list);
    const missing = this.settings.poolSize - list.length - (this.filling.get(key) ?? 0);
    const jobs: Promise<void>[] = [];
    for (let i = 0; i < missing; i++) {
      this.filling.set(key, (this.filling.get(key) ?? 0) + 1);
      jobs.push(
        this.create(target.image, target.memoryBytes)
          .then((container) => {
            if (this.closed) void this.remove(container);
            else list.push({ container, createdAt: Date.now() });
          })
          .catch(() => {
            // İmaj yoksa veya Docker kapalıysa havuz boş kalır; istek gelince hata orada kullanıcıya gösterilir
          })
          .finally(() => this.filling.set(key, (this.filling.get(key) ?? 1) - 1)),
      );
    }
    await Promise.all(jobs);
  }

  /** Eskiyen bekleyen konteynerleri yenileriyle değiştirir. */
  private async recycle(): Promise<void> {
    const maxAge = this.settings.poolMaxIdleSeconds * 1000;
    for (const [key, list] of this.idle) {
      // Liste yerinde değiştirilir: arka planda dolduran işler aynı diziye ekliyor
      let removed = false;
      for (let i = list.length - 1; i >= 0; i--) {
        const entry = list[i]!;
        if (Date.now() - entry.createdAt < maxAge) continue;
        list.splice(i, 1);
        void this.remove(entry.container);
        removed = true;
      }
      if (removed) await this.fill(key);
    }
  }

  private async remove(container: Docker.Container): Promise<void> {
    try {
      await container.remove({ force: true });
    } catch {
      // Zaten silinmiş (AutoRemove) veya Docker'a ulaşılamıyor
    }
  }
}
