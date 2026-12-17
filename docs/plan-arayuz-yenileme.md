# Arayüz yenileme planı: sürüklenebilir düzen, karşılama ekranı ve AI Chat

Tarih: 2026-12-17 · Durum: onaylandı, uygulanacak · Hedef dal: `main`'den açılacak yeni dallar

Bu belge üç işi kapsar:

1. **Panel düzeni:** IDE kutucukları (Workspace'ler, Dosyalar, Editör, Terminal, AI Chat, Grafikler) düzenleme
   modunda sürüklenerek istenen yere konur, sekme olarak üst üste bindirilir, gizlenir; düzen ve kullanıcının
   kendi preset'leri hesaba kaydedilir.
2. **Karşılama ekranı:** "Merhaba, bugün ne üzerinde çalışıyorsun?" sorusu, yeni workspace açma ve workspace'e bağlı
   olmayan AI sohbeti; AI istenirse workspace açar, sohbet o workspace'e taşınır.
3. **AI Chat arayüzü:** açılır listeyle geçmiş sohbet seçimi yerine sohbet listesi, daha iyi yazma alanı ve mesaj
   araçları.

Önerilen sıra: üç ayrı PR (A düzen, B AI Chat arayüzü, C karşılama + workspace'siz AI). C, B'nin sohbet listesini
kullandığı için B'den sonra gelir.

---

## Kararlar (kullanıcı yanıtları)

| # | Konu | Karar |
|---|------|-------|
| 1 | Panel bırakma | Bir panel diğerinin ortasına bırakılınca **sekme olarak üst üste biner** (bugünkü Terminal / AI Chat sekmeleri gibi). Kenarlara bırakınca bölünür. |
| 2 | Ayrı kutucuklar | **AI Chat** ve **Grafikler** ayrı kutucuk olur. Düzen, **Görünüm** menüsünden açılan **düzenleme modunda** ayarlanır ve kaydedilir. |
| 3 | Görünüm menüsü | Araç çubuğunda **Görünüm**; üzerine gelince (hover) açılan menü. Hangi pencerelerin açık olduğu **onay işaretiyle** seçilir. |
| 4 | Editör | **Gizlenemez.** Görünüm menüsünde işareti pasif, sağ tık menüsünde "Gizle" yok. |
| 5 | Sürükleme | Normal kullanımda **sürükleme kapalı**; yalnızca düzenleme modunda açılır. Böylece tablette dokunarak da düzenlenebilir. |
| 6 | Kayıt | Hesaptaki kayıtlı düzen **tarayıcıya taşınır** (giriş yapınca hesabınki geçerli olur). Düzen Görünüm menüsünden **kaydedilir** ve **sıfırlanır**. |
| 7 | Preset'ler | Kullanıcı **kendi düzen preset'lerini** oluşturur, adlandırır, uygular, siler. Hazır preset'ler de vardır. |
| 8 | Karşılama ekranı | **Her açılışta** gösterilir (son workspace'ler kartlarıyla). |
| 9 | Boyut ayarı | Ayırıcılarla boyut ayarı **normal modda da açık**, otomatik kaydedilir. Yerleşim yalnızca düzenleme modunda değişir. |
| 10 | Panel aç/kapat | Görünüm işaretleri ve sağ tık → Gizle **hemen kaydedilir**. |
| 11 | AI'ın workspace açması | Her zaman **onay kartı** (tek tık); kendiliğinden oluşturma yok. |
| 12 | Workspace'siz deneme çalıştırma | **Yok.** Genel sohbette `run_program` kullanılmaz. |
| 13 | Misafir preset'leri | Giriş yapınca **hesaba eklenir** (aynı adda olan atlanır). |
| 14 | Sohbet sabitleme | **Var** (`ai_conversations.pinned`). |
| 15 | Commit / push | Her adım commit'lenir ve **sormadan push'lanır**. PR açma ve birleştirme yine kullanıcıya sorulur. |
| 16 | Misafir bütçesi bitince | Hesap açarak daha yüksek bütçe alınabileceği, yazılan kodların hesaba aktarılacağı belirtilir; altta **Giriş yap** düğmesi (B6). |

Ek istekler: karşılama ekranı (workspace'siz AI sohbeti, AI'ın workspace açması ve sohbetin taşınması) ve AI Chat
arayüzünün iyileştirilmesi. Ayrıca önceki plandaki şu maddeler geçerli: araç çubuğundan workspace gizleme düğmesi ve
"Örnek / Örneği aç" kaldırılır; örnek, yeni workspace oluşturulurken seçilir, varsayılan her dilde "Merhaba Dünya".

---

## Bugünkü durum (kodda)

- `apps/web/src/routes/+page.svelte` (601 satır): araç çubuğu, `<aside>` içinde Workspace'ler + Dosyalar, editör,
  `TerminalPane`. Ayırıcılar `lib/ide/layout.svelte.ts` `splitter` eylemiyle, oranlar localStorage'da
  (`oc--split-s`, `--split-x`, `--split-y`). Workspace paneli yalnızca sol/üst arasında taşınır, `Ctrl+B` gizler.
- `lib/ide/TerminalPane.svelte`: Terminal ve AI Chat aynı panelde sekme (`chat.tab`), grafik paneli altta.
- Yeni workspace: `workspaces.create()` → `NameDialog` (ad + dil) → `starterFiles` dilin ilk örneğini yazar.
  Yedi dilin hepsinde `sort_order = 1` örneği zaten "Merhaba Dünya".
- Misafir ilk açılışta `createDefault()` ile otomatik bir workspace alır.
- AI Chat: `ai_conversations.workspace_id NOT NULL`; giriş yapanın sohbetleri workspace'e bağlı, misafirinkiler
  `localStorage['oc-chat:<workspace>']`. Geçmiş, `ChatPanel.svelte` başındaki `<select class="chat-select">` ile
  seçilir. Araçlar: `write_file`, `delete_file`, `run_program`.

---

## A. Panel düzeni

### A1. Düzen modeli (`packages/shared/src/layout.ts`)

Sunucu ve tarayıcı aynı şemayı kullanır (`WorkspaceRules` gibi).

```ts
type PanelId = 'workspaces' | 'files' | 'editor' | 'terminal' | 'chat' | 'figures';

type LayoutNode =
  | { type: 'split'; direction: 'row' | 'column'; sizes: number[]; children: LayoutNode[] } // sizes: yüzde, toplam 100
  | { type: 'tabs'; panels: PanelId[]; active: PanelId };

interface Layout {
  version: 1;
  root: LayoutNode;
  hidden: { panel: PanelId; path: number[]; index: number }[]; // gizlenen panel eski yerini hatırlar
  zoom?: { editor?: number; terminal?: number; chat?: number }; // öneri: yakınlaştırma da düzene girer
}
```

- `validateLayout(value): Layout | null` ve `repairLayout(layout)`: her panel tam bir kez (ağaçta ya da `hidden`'da),
  editör her zaman ağaçta, boş sekme grubu yok, tek çocuklu bölme katlanır, derinlik ≤ 6, boyut ≥ %5, bilinmeyen
  panel atılır, eksik panel varsayılan yerine eklenir. Bozuk veri → varsayılan düzen.
- Hazır preset'ler: **VS Code tarzı** (solda Workspace'ler/Dosyalar, ortada editör, altta Terminal | AI Chat sekmesi,
  sağda Grafikler), **Terminal sağda** (bugünkü düzen), **Terminal solda**, **Odak** (yalnızca editör + terminal).
- Sınırlar: JSON ≤ 8 KB, kullanıcı preset'i en fazla 10, preset adı en fazla 40 karakter.
- Birim testleri: doğrulama, onarım, panel taşıma/bölme/sekmeleme işlemleri (saf fonksiyonlar).

### A2. Panelleri ayırma (davranış değişmeden)

`+page.svelte` küçülür; her kutucuk kendi bileşeni olur:
`WorkspacesPanel`, `FilesPanel`, `EditorPanel`, `TerminalPanel`, `ChatPanel` (sekmeden çıkar), `FiguresPanel`
(`TerminalPane` içinden ayrılır). Ortak `PanelHeader` (başlık, panelin kendi düğmeleri, sağ tık menüsü).
Bu adım bittiğinde arayüz bugünkü gibi görünür; sonraki adımlar yalnızca yerleşimi değiştirir.

### A3. Düzen motoru (`lib/ide/dock/`)

- `DockLayout.svelte` ağacı özyinelemeli çizer; bölmeler CSS grid/flex, aralarda ayırıcı (bugünkü `splitter`
  mantığı genelleştirilir: sürükleme, ok tuşları, çift tıkla eşit böl). `refreshSplitters` kalkar,
  CodeMirror ve terminal boyutu `ResizeObserver` ile izlenir.
- Paneller DOM'da **bir kez** oluşturulur ve yerleri değişince taşınır (editör durumu, terminal çıktısı, sohbet akışı
  kaybolmaz). Gizli panel bileşeni yaşamaya devam eder, yalnızca görünmez.
- Sekme grubu: başlıkta sekmeler; tek panelli grupta sekme şeridi yerine panel başlığı görünür.
- Dar panelde içerik uyumu: Workspace listesi kısa ve geniş bir alana konursa yatay şerit gibi akar
  (container query). Bugünkü "Üste taşı" düğmesi kalkar.

### A4. Düzenleme modu

- **Görünüm → Düzeni düzenle** ile açılır. Üstte ince bir şerit: "Düzenleme modu · paneli başlığından tutup
  sürükleyin" + **Kaydet**, **Vazgeç**, **Varsayılana dön**.
- Panel başlığı/sekmesi tutulup sürüklenir (pointer olayları; fare, kalem ve dokunmatik). Hedef panelin üzerinde
  beş bırakma bölgesi: sol, sağ, üst, alt (böler), orta (sekme olarak ekler). Bırakmadan önce yarı saydam önizleme.
- Düzenleme modunda paneller içerikle etkileşmez (yanlışlıkla yazma / tıklama olmaz), her panelde "Gizle" düğmesi
  görünür.
- **Vazgeç** ve `Esc` modu açmadan önceki düzene döner. **Kaydet** düzeni uygular ve kaydeder (A6).
- Klavye ile de yapılabilir: odaktaki panelde `Ctrl+Alt+ok` paneli o yöne taşır (erişilebilirlik; tablet klavyesi).
- Normal modda panel sürükleme kapalıdır. Ayırıcılarla boyut ayarı normal modda da açıktır ve otomatik kaydedilir
  (bugünkü davranış); yalnızca **yerleşim** düzenleme moduna bağlıdır (karar 9).

### A5. Gizleme ve Görünüm menüsü

- Panel başlığına **sağ tık** → `Gizle`, `Sekmeyi sağa böl`, `Alta böl`, `Düzeni düzenle`. Editörde `Gizle` yok.
- Gizlenen panel `hidden` listesine eski yeriyle yazılır; tekrar açılınca oraya döner (yer artık yoksa en yakın
  gruba eklenir).
- Araç çubuğunda **Görünüm** (hover ile açılır; dokunmatik ve klavye için tıklama/Enter ile de açılır, kapanması
  küçük bir gecikmeyle olur, menü çizgisinden çıkınca kapanmaz):
  - Paneller: ☑ Workspace'ler, ☑ Dosyalar, ☑ Editör (pasif), ☑ Terminal, ☑ AI Chat, ☑ Grafikler
  - Düzeni düzenle…
  - Hazır düzenler ▸ VS Code tarzı · Terminal sağda · Terminal solda · Odak
  - Benim düzenlerim ▸ (kullanıcı preset'leri) · Mevcut düzeni kaydet… · Düzenleri yönet…
  - Düzeni kaydet · Varsayılana sıfırla
- Kısayollar: `Ctrl+B` Workspace'ler + Dosyalar'ı aç/kapat, `Ctrl+J` Terminal'i aç/kapat, ``Ctrl+` `` editör ↔
  terminal odağı (bugünkü gibi). Kısayollar penceresi güncellenir.
- Araç çubuğundan **workspace gizleme düğmesi** ve **Örnek / Örneği aç** kaldırılır.

### A6. Kaydetme ve sunucu

Veritabanı (`migrations/0004_ui_layout.ts`):

```sql
ALTER TABLE users ADD COLUMN ui_layout jsonb;            -- NULL: kaydedilmiş düzen yok (varsayılan)
CREATE TABLE layout_presets (
  id          integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id     integer      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name        varchar(40)  NOT NULL,
  layout      jsonb        NOT NULL,
  created_at  timestamptz  NOT NULL DEFAULT now(),
  updated_at  timestamptz  NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_layout_presets_name ON layout_presets (user_id, lower(name));
```

API (`routes/layout.ts`, giriş gerekli, CSRF ve hız sınırı bugünkü gibi, gövde Zod + `validateLayout`):

- `GET /api/layout` → `{ layout, presets: [{ id, name, layout }] }`
- `PUT /api/layout` → mevcut düzeni kaydet; `DELETE /api/layout` → varsayılana sıfırla
- `POST /api/layout/presets`, `PUT /api/layout/presets/:id` (ad / düzen), `DELETE /api/layout/presets/:id`

Tarayıcı (`lib/ide/dock/store.svelte.ts`):

- Misafir: düzen ve preset'ler localStorage'da (`oc-layout`, `oc-layout-presets`).
- Üye: sayfa açılırken önce yerel önbellek (titreme olmasın), ardından `GET /api/layout`; **hesaptaki düzen
  tarayıcıdakinin üzerine yazılır** (karar 6). Hesapta düzen yoksa tarayıcıdaki kullanılır.
- Kaydetme: düzenleme modunda **Kaydet** ve Görünüm → **Düzeni kaydet** açıkça kaydeder. Boyut değişiklikleri ve
  panel aç/kapat 1 sn bekletilerek otomatik kaydedilir (karar 9, 10).
- Misafirken oluşturulan preset'ler giriş yapınca hesaba eklenir; hesapta aynı adda olan atlanır, eklenenler
  tarayıcıdan silinir ve bildirimle söylenir (karar 13).
- Eski localStorage anahtarları (`oc-workspace-panel`, `oc--split-*`) ilk açılışta bir kez okunup en yakın düzene
  çevrilir, sonra silinir.

Testler: API (sahiplik, şema reddi, 8 KB sınırı, preset sayısı/ad çakışması), birim (store birleştirme).

### A7. Dar ekran

- **Tablet (≥ 700 px):** tam düzen; düzenleme modu dokunmatikle çalışır (karar 5'in amacı).
- **Telefon (< 700 px):** düzen ağacı yerine tek sütun ve altta sekme çubuğu (Editör · Terminal · AI Chat ·
  Dosyalar …). Düzenleme modu bu genişlikte gizlenir; kaydedilen düzen bozulmaz, geniş ekrana dönünce geri gelir.

### A8. Yeni workspace penceresinde örnek seçimi

- `NameDialog` (`withLanguage`) bir **Örnek** listesi alır; seçilen dile göre süzülür, varsayılan "Merhaba Dünya".
- **Öneri:** örnek "Merhaba Dünya" dışındaysa ad önerisi örneğin başlığı olur (ör. "Matplotlib grafiği"); kullanıcı adı
  elle değiştirdiyse dokunulmaz.
- Stdin isteyen örnekte bugünkü ipucu bildirimi korunur. Zip'ten workspace açmada örnek listesi görünmez.
- `?dil=python` bağlantısı (dil sayfaları) bugünkü gibi çalışır.

---

## B. AI Chat arayüzü

### Sorunlar

- Geçmiş sohbetler bir `<select>` içinde: başlıklar kesiliyor, tarih yok, arama yok, yeniden adlandırma/silme ayrı
  düğmelerde ve yalnızca açık sohbet için.
- Sohbetler yalnızca açık workspace'e göre görülebiliyor; başka workspace'teki bir sohbeti bulmak için önce o
  workspace'i açmak gerekiyor.
- Model menüsü başlıkta, yazma alanından uzak.

### Öneriler

1. **Sohbet listesi (açılır liste yerine):**
   - Panel genişse (container query ≥ 520 px) solda daraltılabilir bir liste; darsa başlıktaki **Geçmiş** düğmesiyle
     panelin üzerine kayan bir çekmece.
   - Tarihe göre gruplar: Bugün, Dün, Son 7 gün, Daha eski. Her satırda başlık, son mesaj zamanı ve (tüm sohbetler
     görünümünde) workspace adı.
   - Üstte **arama** (başlıkta ve mesaj metninde) ve kapsam düğmesi: **Bu workspace** / **Tümü** (C'deki genel
     sohbetler dahil). Başka workspace'in sohbetine tıklamak o workspace'i açar.
   - Satırın üzerine gelince / sağ tıkla: yeniden adlandır (satır içinde), sil (onaylı), sabitle. Sabitlenenler
     listenin en üstünde "Sabitlenmiş" grubunda durur.
2. **Başlık:** sohbet başlığı (tıklayınca yeniden adlandırılır), **Yeni sohbet** düğmesi (`Ctrl+Shift+L` önerisi),
   Geçmiş düğmesi. Yakınlaştırma düğmeleri panel başlığında kalır.
3. **Yazma alanı (Claude benzeri):** içerikle büyüyen kutu, `Enter` gönder / `Shift+Enter` yeni satır, sağ altta
   gönder ↔ durdur düğmesi, sol altta **model seçici** (başlıktan buraya taşınır) ve kalan bütçe göstergesi.
   Bağlam çipleri: "açık dosya: main.py" (kaldırılabilir), editörde seçili kod varsa "seçim (12 satır)".
4. **Mesaj araçları:** kopyala, son cevabı yeniden üret, son kullanıcı mesajını düzenleyip yeniden gönder; kod
   bloklarında **Kopyala** ve **Editöre ekle** (imleç yerine; geri alınabilir).
5. **Boş durum:** öneri çipleri kalır; workspace'siz durumda karşılama ekranındaki sohbetle aynı görünüm.
6. **Misafirin bütçesi bitince (karar 16):** bugün yalnızca düz metin olan `limitMessage` yerine sohbette bir kart:
   - "Deneme bütçesi bitti. Yaklaşık … sonra yer açılmaya başlar."
   - "Ücretsiz bir hesap açarsanız çok daha yüksek bir yapay zekâ bütçesi alırsınız." (misafir ve üye bütçeleri
     sunucudaki ayarlardan sayıyla gösterilir, ör. "≈ 4 kat").
   - "Bu tarayıcıda yazdığınız kodlar (workspace'ler) giriş yaptığınız hesaba otomatik aktarılır." Hiç
     değiştirilmemiş başlangıç workspace'i ve workspace sınırını aşanlar aktarılmaz; kartta bu ayrıntı kısa not
     olarak geçer (bugünkü `workspaces.start` davranışı).
   - Altta **Giriş yap** (birincil) ve **Ücretsiz kayıt ol** düğmeleri; giriş sonrası mevcut `returnUrl` ile editöre dönülür.
   - Aynı kart bütçe azaldığında (ör. %10 altı) yazma alanının üstünde ince bir uyarı olarak da çıkar.
   - Sunucu: `/api/ai/quota` ve hata cevabı `{ code: 'guest_budget', resetSeconds, guestBudget, userBudget }`
     döner; metin istemcide çizilir (düz metin, `{@html}` yok).
   - **Öneri:** misafirin bu tarayıcıdaki AI sohbet geçmişi de girişte workspace'leriyle birlikte hesaba aktarılsın
     (bugün aktarılmıyor). Kartta "kodlarınız ve sohbetleriniz" denir. Kabul edilmezse yalnızca kodlar söylenir.

### Sunucu

- `GET /api/ai/conversations?scope=workspace|all&workspaceId=&q=&before=` → sayfalı liste
  (`id, title, workspaceId, workspaceName, updatedAt, pinned`). Bugünkü
  `GET /api/ai/workspaces/:id/conversations` yeni uca yönlendirilir.
- Yeniden adlandırma ucu (bugünkü `PUT /conversations/:id`) korunur; `pinned` için `migrations/0005_ai_pinned.ts`'te
  `ai_conversations.pinned boolean NOT NULL DEFAULT false`; `PUT /conversations/:id` `pinned` alanını da alır.
- Arama `ILIKE` ile başlık + mesaj metni, kullanıcı başına sınırlı; büyürse `pg_trgm` indeksi.
- Misafir: liste localStorage'daki tüm workspace anahtarları taranarak tarayıcıda oluşturulur.

---

## C. Karşılama ekranı ve workspace'siz AI

### Ekran

- Ortada: "**Merhaba{, ad}, bugün ne üzerinde çalışıyorsun?**" başlığı; altında büyük bir yazma alanı (model seçici
  dahil, B3 ile aynı bileşen) ve iki ana düğme: **Yeni workspace** (A8 penceresi) ve **Zip'ten aç**.
- Altında: dil kısayolları (Python, C, C++, Java, C#, JavaScript, Rust; tek tıkla Merhaba Dünya workspace'i),
  **son workspace'ler** kartları (giriş yapmışsa) ve son genel sohbetler.
- Yazma alanına yazılan soru **workspace'e bağlı olmayan** bir sohbet başlatır; ekran sohbet görünümüne geçer
  (Claude'daki gibi ortada tek sütun).
- Araç çubuğunda **Ana sayfa** düğmesi (logo) karşılama ekranına döner; IDE paneli arka planda durumunu korur.
- Karşılama ekranı **her açılışta** gelir (karar 8). Son çalışılan workspace en üstte büyük bir
  "**Devam et: <ad>**" kartıyla durur, tek tıkla IDE'ye dönülür. Sayfa yenilense de karşılama gelir.
- Misafire artık otomatik "Workspace 1" açılmaz. Dil sayfasından `?dil=` ile
  gelen ve paylaşım bağlantısından "Editörde aç" diyen doğrudan IDE'ye gider.
- SEO: `/` için başlık, açıklama ve `canonical` aynı kalır; karşılama ekranı istemcide çizilir.

### AI'ın workspace açması

- Workspace'siz sohbette ajanın araçları: `create_workspace(name, language, files, main_file)`; `write_file` /
  `delete_file` / `run_program` yalnızca workspace bağlamında. Sistem istemi etkin dilleri, ana dosya adlarını ve
  `WorkspaceRules`'u içerir; dosyalar sunucuda `validateWorkspace` ile denetlenir.
- Model aracı çağırınca sohbette bir **workspace kartı** çıkar: ad, dil, dosyalar (diff görünümü gibi açılır) ve
  **Workspace'i oluştur** / **Yok say** düğmeleri (bugünkü "Uygula / Yok say" deseni). Kullanıcı açıkça
  istemiş olsa bile tek tık onay; kendiliğinden oluşturma yok (karar 11). Genel sohbette `run_program` yoktur
  (karar 12); kod, workspace oluşturulduktan sonra çalıştırılır.
- **Oluştur** denince:
  1. Tarayıcı workspace'i oluşturur (misafirde yerel, üyede sunucuya kaydedilip kimliği alınır).
  2. Üye: `PUT /api/ai/conversations/:id/workspace { workspaceId }` sohbeti workspace'e bağlar (iki sahiplik de
     kontrol edilir). Misafir: `oc-chat:genel` içindeki sohbet `oc-chat:<workspace>` altına taşınır.
  3. IDE açılır, workspace seçilir, AI Chat paneli aynı sohbeti gösterir; sonraki turlar workspace bağlamıyla
     (dosyalar, `run_program`) devam eder.

### Sunucu

`migrations/0006_ai_general_chats.ts`:

```sql
ALTER TABLE ai_conversations ADD COLUMN user_id integer REFERENCES users (id) ON DELETE CASCADE;
UPDATE ai_conversations c SET user_id = w.user_id FROM workspaces w WHERE w.id = c.workspace_id;
ALTER TABLE ai_conversations ALTER COLUMN user_id SET NOT NULL,
                             ALTER COLUMN workspace_id DROP NOT NULL;
CREATE INDEX ix_ai_conversations_user ON ai_conversations (user_id, updated_at);
```

- Sahiplik kontrolleri `workspaces.user_id` yerine `ai_conversations.user_id` ile yapılır (`conversations.ts`).
- Workspace silinince sohbetleri bugünkü gibi silinir (`ON DELETE CASCADE` korunur); genel sohbetler kullanıcıyla
  silinir.
- `POST /api/ai/send`: `workspaceId` ve `languageId` boş olabilir (genel mod); bütçe, hız sınırı ve kullanım ölçümü
  aynı.
- Testler: sahte Gemini ile genel sohbet, `create_workspace` çağrısı, geçersiz dosya reddi, sohbeti bağlama
  (başkasının workspace'i / sohbeti → 404), misafir akışı.

---

## Uygulama adımları

Her adım ayrı commit; her PR sonunda `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` ve tarayıcıda
deneme (masaüstü, tablet 768×1024, telefon 375×812).

**PR A: düzen** (dal `ui-layout`)
1. Ortak düzen modeli, doğrulama, hazır preset'ler, birim testleri.
2. Panelleri bileşenlere ayırma (görünüm değişmeden).
3. Düzen motoru: ağaç, bölmeler, sekme grupları, boyut ayarı.
4. Düzenleme modu: sürükle-bırak (fare + dokunmatik), önizleme, Kaydet / Vazgeç, klavyeyle taşıma.
5. Gizleme, sağ tık menüsü, Görünüm menüsü, kısayollar; araç çubuğundan eski düğmelerin kaldırılması.
6. Sunucu: `0004_ui_layout`, `/api/layout` uçları, API testleri.
7. Tarayıcı deposu: misafir/üye kaydı, preset yönetimi, eski anahtarların taşınması.
8. Yeni workspace penceresinde örnek seçimi.
9. Telefon düzeni, belgeler (README, CLAUDE.md), doğrulama.

**PR B: AI Chat arayüzü** (dal `ai-chat-ui`)
10. Misafir bütçe kartı (B6): sunucu hata kodu ve bütçe sayıları, kart, Giriş yap / Kayıt ol düğmeleri, testler.
    Küçük ve bağımsız olduğu için PR B'nin ilk adımı.
11. Sohbet listesi ucu, sabitleme migration'ı, testler.
12. Sohbet listesi / çekmece, arama, kapsam, satır işlemleri.
13. Başlık, yazma alanı, model seçicinin taşınması, bağlam çipleri, mesaj araçları.

**PR C: karşılama ve workspace'siz AI** (dal `welcome-ai`)
14. `0006_ai_general_chats`, genel mod, `create_workspace` aracı, sohbet bağlama ucu, testler.
15. Karşılama ekranı, Ana sayfa düğmesi, misafir ilk açılış akışı.
16. Workspace kartı, oluşturma ve sohbet taşıma (üye + misafir), belgeler, doğrulama.

---

## Sorular

Açık soru kalmadı; yanıtlar "Kararlar" tablosunda (8–16). B6'daki "misafirin sohbet geçmişi de hesaba aktarılsın"
önerisi de onaylandı (bütçe kartında "kodlarınız ve sohbetleriniz" yazılır).
