/**
 * Editör sayfasının ortak arayüz durumu: üstteki bildirim şeridi, ad/dil penceresi, dosya indirme.
 */

export type NoticeKind = 'info' | 'success' | 'error';

export interface Notice {
  text: string;
  kind: NoticeKind;
  /** İsteğe bağlı düğme (ör. "Geri al"). Düğmeli bildirim kendiliğinden kapanmaz. */
  action: { label: string; onClick: () => void } | null;
}

export const notice = $state<{ current: Notice | null }>({ current: null });
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

export function notify(text: string, kind: NoticeKind = 'info', action: Notice['action'] = null): void {
  notice.current = { text, kind, action };
  clearTimeout(noticeTimer);
  if (kind !== 'error' && !action) noticeTimer = setTimeout(hideNotice, 7000);
}

export function hideNotice(): void {
  clearTimeout(noticeTimer);
  notice.current = null;
}

// ---------------------------------------------------------------------------
// Ad / dil sorma penceresi (NameDialog.svelte çizer)
// ---------------------------------------------------------------------------

export interface NameDialogOptions {
  title: string;
  label: string;
  value?: string;
  placeholder?: string;
  hint?: string;
  confirmText: string;
  /** Dil seçimi de istenir (yeni workspace, zip'ten workspace). */
  withLanguage?: boolean;
  /** Seçilen dilin başlangıç örneklerinden biri seçilebilir (yalnızca yeni workspace). */
  withExample?: boolean;
  /** Örnek değişince benzersiz ad önerisi üretmek için (kullanıcı adı elle değiştirmediyse). */
  suggestName?: (base: string) => string;
  languageId?: number;
  /** Sorun yoksa null, varsa kullanıcıya gösterilecek mesaj. */
  validate?: (name: string) => string | null;
}

export interface NameAnswer {
  name: string;
  languageId: number;
  exampleId?: number;
}

export const nameDialog = $state<{ request: { options: NameDialogOptions; resolve: (a: NameAnswer | null) => void } | null }>({
  request: null,
});

/** Pencereyi açar; "Vazgeç" veya Esc ile null döner. */
export function askName(options: NameDialogOptions): Promise<NameAnswer | null> {
  nameDialog.request?.resolve(null);
  return new Promise((resolve) => {
    nameDialog.request = { options, resolve };
  });
}

// ---------------------------------------------------------------------------
// Onay penceresi (ConfirmDialog.svelte çizer): tarayıcının confirm() penceresi yerine, temaya uygun
// ---------------------------------------------------------------------------

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText: string;
  cancelText?: string;
  /** Silme gibi geri alınamaz işlemler: onay düğmesi kırmızı olur. */
  danger?: boolean;
}

export const confirmDialog = $state<{ request: { options: ConfirmOptions; resolve: (ok: boolean) => void } | null }>({
  request: null,
});

/** Pencereyi açar; "Vazgeç" veya Esc ile false döner. */
export function askConfirm(options: ConfirmOptions): Promise<boolean> {
  confirmDialog.request?.resolve(false);
  return new Promise((resolve) => {
    confirmDialog.request = { options, resolve };
  });
}

// ---------------------------------------------------------------------------
// İndirme
// ---------------------------------------------------------------------------

/** Tarayıcıda oluşturulan bir dosyayı indirir. */
export function saveBlob(blob: Blob, fileName: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** Workspace adından indirme için güvenli bir dosya adı ("Ödev 3 / deneme" -> "Ödev 3 - deneme"). */
export function downloadName(name: string): string {
  // eslint-disable-next-line no-control-regex
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/^[\s.]+|[\s.]+$/g, '') || 'calisma-ortami';
}

/** Kısa süreli tarayıcı depolaması: hata olursa (gizli pencere, dolu alan) sessizce geçer. */
export const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): boolean {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },
  remove(key: string): void {
    try {
      localStorage.removeItem(key);
    } catch {
      /* yok say */
    }
  },
};
