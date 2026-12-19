<script lang="ts">
  import { site } from '#lib/site.svelte.ts';

  // Metindeki veri sorumlusu, iletişim ve saklama süreleri sunucu ayarlarından gelir (PRIVACY_OWNER, PRIVACY_CONTACT ...).
  const LAST_UPDATED = '17 Aralık 2026';
</script>

<svelte:head><title>Gizlilik ve Aydınlatma Metni · Online Compiler</title></svelte:head>

<article class="legal-wrap panel">
        <h1>Gizlilik ve Aydınlatma Metni</h1>
        <p class="subtitle">Son güncelleme: {LAST_UPDATED}</p>

        <h2>Veri sorumlusu</h2>
        <p>{site.privacyOwner}. İletişim: {site.privacyContact}</p>

        <h2>Hangi verileri işliyoruz?</h2>
        <table class="legal-table">
            <thead><tr><th>Veri</th><th>Ne zaman</th><th>Amaç</th><th>Saklama süresi</th></tr></thead>
            <tbody>
                <tr><td>Kullanıcı adı, şifrenin özeti (şifrenin kendisi saklanmaz), kayıt tarihi, seçtiğiniz site teması</td>
                    <td>Hesap açınca</td><td>Hesabın oluşturulması ve girişin sağlanması</td><td>Hesap silinene kadar</td></tr>
                <tr><td>E-posta adresi ve doğrulanıp doğrulanmadığı; doğrulama kodunun özeti (kodun kendisi saklanmaz), gönderim
                        zamanı ve deneme sayısı</td>
                    <td>Hesap açınca, adresi Hesabım'dan değiştirince veya doğrulama kodu isteyince</td>
                    <td>Adresin size ait olduğunun doğrulanması ve hesabın tek bir gerçek kişiye bağlanması (toplu sahte hesaba karşı).
                        Yalnızca doğrulama kodu gönderilir; reklam, bülten veya pazarlama e-postası gönderilmez</td>
                    <td>Adres: hesap silinene kadar (değiştirince eskisi silinir). Doğrulama kodu: doğrulanana kadar, en fazla 15 dakika</td></tr>
                <tr><td>Şifre sıfırlama/değiştirme kodunun ve kod doğrulandıktan sonra verilen tek kullanımlık jetonun özeti
                        (kendileri saklanmaz), gönderim zamanı ve deneme sayısı</td>
                    <td>"Şifremi unuttum" veya Hesabım'dan "Şifre değiştir" ile kod isteyince</td>
                    <td>Şifreyi yalnızca e-posta adresinin sahibinin değiştirebilmesi</td>
                    <td>Şifre değişene kadar; kod 15, jeton 15 dakika geçerlidir, süresi dolan kayıtlar sonraki isteklerde silinir</td></tr>
                <tr><td>Google hesabınızın kimlik numarası (Google'ın verdiği değişmeyen "sub" değeri) ve e-posta adresi</td>
                    <td>"Google ile devam et" ile hesap açınca veya Hesabım'dan Google hesabı bağlayınca</td>
                    <td>Google ile girişin sağlanması; e-posta yalnızca Hesabım'da hangi hesabın bağlı olduğunu göstermek için</td>
                    <td>Bağlantıyı kaldırana veya hesap silinene kadar</td></tr>
                <tr><td>Çalışma ortamları ve dosyaların içeriği</td>
                    <td>Giriş yapmışken kaydedince</td><td>Kodlarınızın saklanması (hizmetin kendisi)</td><td>Siz silene veya hesap silinene kadar</td></tr>
                <tr><td>AI Chat sohbetleri: mesajlarınız, yapay zekânın cevapları, düşünme özetleri, çalıştırma adımları, önerdiği
                        dosya değişiklikleri ve kullanılan token sayıları</td>
                    <td>Giriş yapmışken AI Chat'i kullanınca</td><td>Sohbet geçmişinin çalışma ortamıyla birlikte saklanması (hizmetin kendisi)</td>
                    <td>Sohbeti, çalışma ortamını veya hesabı silene kadar</td></tr>
                <tr><td>Oturum kaydı (rastgele anahtarın özeti, açılış ve son kullanım zamanı)</td>
                    <td>Giriş yapınca</td><td>Güvenli oturum, çıkışta oturumun kapatılması</td><td>Çıkışa kadar; {site.sessionIdleDays} gün kullanılmazsa kendiliğinden kapanır</td></tr>
                <tr><td>IP adresi, tarayıcı parmak izinin özeti (ekran, saat dilimi, dil, grafik kartı gibi özelliklerden hesaplanan
                        tek yönlü SHA-256 özeti), cihaz çerezi, kullanım zamanı</td>
                    <td>AI Chat'i kullanınca</td><td>Token bütçesinin uygulanması ve kötüye kullanımın önlenmesi (her yapay zekâ
                        çağrısının zamanı, modeli ve token sayıları)</td><td>{site.aiRetentionDays} gün</td></tr>
                <tr><td>Paylaşım bağlantısı: paylaştığınız çalışma ortamının adı, dili ve dosyalarının o anki kopyası, bağlantının
                        kaç kez görüntülendiği ve editörde açıldığı. Bağlantıyı açanlara adınız veya e-postanız gösterilmez</td>
                    <td>"Paylaş" penceresinde bağlantı oluşturunca veya güncelleyince</td><td>Kodunuzun bağlantıyı bilen kişilerle
                        paylaşılması (hizmetin kendisi)</td><td>Paylaşımı kaldırana, çalışma ortamını veya hesabı silene kadar</td></tr>
                <tr><td>Günlük kullanım sayıları: o gün editörü açtınız mı, kaç kez kod çalıştırdınız, kaç AI mesajı gönderdiniz.
                        Giriş yapmadıysanız IP adresiniz yazılmaz; yerine gizli bir anahtarla hesaplanan, geri çevrilemeyen özeti tutulur</td>
                    <td>Editörü açınca, "Çalıştır"a basınca, AI Chat'i kullanınca</td><td>Sitenin ne kadar kullanıldığını ölçmek ve
                        geliştirmek (meşru menfaat); kodunuz veya mesajlarınızın içeriği bu sayılara girmez</td><td>{site.activityRetentionDays} gün</td></tr>
                <tr><td>Çalıştırdığınız kod, girdiler ve çıktılar</td>
                    <td>"Çalıştır"a basınca</td><td>Kodun çalıştırılması</td><td>Saklanmaz; çalışma bitince silinir</td></tr>
                <tr><td>Hata ve güvenlik günlükleri (zaman, adres, IP; kod ve şifre yazılmaz)</td>
                    <td>Hata veya güvenlik olayında</td><td>Hizmetin güvenliği ve sorunların giderilmesi</td><td>{site.logRetentionDays} gün</td></tr>
            </tbody>
        </table>
        <p>Hukuki sebepler (KVKK md. 5/2): sözleşmenin kurulması ve ifası (hesap, çalışma ortamları), meşru menfaat (güvenlik, kötüye kullanımın
            önlenmesi, kota, kullanım ölçümü). Kişisel verileriniz pazarlama amacıyla kullanılmaz ve satılmaz.</p>

        <h2>Verilerin aktarıldığı hizmetler</h2>
        <ul>
            <li><strong>Yapay zekâ sağlayıcıları: Google (Gemini API), Groq, Cloudflare (Workers AI)</strong> — AI Chat'i
                kullandığınızda, açık çalışma ortamının dosyaları, bu sohbetin önceki mesajları, yazdığınız mesaj ve yapay zekânın
                denediği programın çıktısı (hata mesajları dahil) cevap üretmek için <strong>model menüsünde seçili modelin
                sağlayıcısına</strong> gönderilir (yurt dışına aktarım). Seçili model kullanım sınırına ulaşırsa veya hata verirse
                tur, listedeki başka bir modelle (başka bir sağlayıcıda olabilir) devam eder; menüde her modelin sağlayıcısı
                yazar. Site bu sağlayıcıların <strong>ücretsiz katmanlarını</strong> kullanır. Gönderilen verilerin sağlayıcı
                tarafından nasıl işlendiği o sağlayıcının şartlarına tabidir; Google'ın şartlarına göre Gemini API'nin ücretsiz
                katmanında gönderilen veriler Google tarafından ürünlerini geliştirmek için kullanılabilir ve incelenebilir. Bu
                özellik isteğe bağlıdır; kullanmazsanız hiçbir veri gönderilmez. Gizli veya kişisel bilgi içeren dosyalarda
                kullanmayın.</li>
            <li><strong>Google (Google ile giriş)</strong> — "Google ile devam et"i kullanırsanız Google'ın giriş sayfasına
                yönlendirilirsiniz ve Google bize hesabınızın kimlik numarasını, e-posta adresinizi, e-postanın doğrulanıp
                doğrulanmadığını ve adınızı bildirir. Adınız ve Google'ın verdiği erişim anahtarları saklanmaz; Google'a
                sizin adınıza başka bir istek yapılmaz. Bu özellik isteğe bağlıdır; kullanıcı adı ve şifreyle de giriş
                yapabilirsiniz.</li>
            <li><strong>E-posta gönderim hizmeti (SMTP)</strong> — doğrulama kodu, site yöneticisinin ayarladığı SMTP sunucusu
                üzerinden gönderilir; bu hizmete e-posta adresiniz ve kodu içeren ileti iletilir. Google ile hesap açtıysanız Google'ın
                doğruladığı adres kullanılır ve kod gönderilmez.</li>
            <li><strong>Cloudflare</strong> — site Cloudflare üzerinden yayınlanır (güvenlik ve hız); bağlantı bilgileriniz (IP adresi
                gibi) Cloudflare'dan geçer. Kayıt ve şifre sıfırlamada Cloudflare Turnstile ("robot değilim" doğrulaması) kullanılır.</li>
        </ul>

        <h2>Çerezler ve tarayıcı depolaması</h2>
        <table class="legal-table">
            <thead><tr><th>Ad</th><th>Amaç</th><th>Süre</th></tr></thead>
            <tbody>
                <tr><td><code>oc_session</code></td><td>Giriş oturumu (zorunlu)</td><td>Çıkışa kadar; {site.sessionIdleDays} gün kullanılmazsa kapanır</td></tr>
                <tr><td><code>oc_google_state</code>, <code>oc_google_pending</code></td><td>Google ile girişin güvenliği
                    (isteğin size ait olduğunun doğrulanması) ve hesap oluşturma adımı; şifreli, girişten sonra silinir</td><td>En fazla 15 dakika</td></tr>
                <tr><td><code>oc_ai_device</code></td><td>Yapay zekâ kullanım hakkının uygulanması</td><td>1 yıl</td></tr>
                <tr><td>Cloudflare çerezleri (ör. <code>__cf_bm</code>)</td><td>Bot ve saldırı koruması (Cloudflare)</td><td>Kısa süreli</td></tr>
                <tr><td>Tarayıcı depolaması (localStorage)</td><td>Giriş yapmadan oluşturduğunuz çalışma ortamları ve AI Chat sohbetleri,
                    tema, panel boyutları ve seçili model; sizin tarayıcınızda kalır (misafir sohbet geçmişi yalnızca mesaj
                    gönderirken yapay zekâya bağlam olarak gönderilir, sunucuda saklanmaz)</td><td>Siz silene kadar</td></tr>
            </tbody>
        </table>
        <p>Reklam veya izleme (analytics) çerezi kullanılmaz.</p>

        <h2>Haklarınız (KVKK md. 11)</h2>
        <p>Verilerinizin işlenip işlenmediğini öğrenme, bilgi talep etme, düzeltilmesini veya silinmesini isteme, itiraz etme ve zarara
            uğramanız hâlinde tazminat talep etme haklarına sahipsiniz.</p>
        <ul>
            <li><strong>Düzeltme:</strong> e-posta adresinizi <a href="/hesap">Hesabım</a> → <em>E-posta adresi</em>
                bölümünden değiştirebilirsiniz (yeni adres doğrulanır).</li>
            <li><strong>Verilerinizin kopyası:</strong> giriş yapıp <a href="/hesap">Hesabım</a> → <em>Verilerimi indir</em>.</li>
            <li><strong>Silme:</strong> <a href="/hesap">Hesabım</a> → <em>Hesabı sil</em>; hesap, çalışma ortamları, AI Chat sohbetleri,
                oturumlar ve yapay zekâ kayıtları kalıcı olarak silinir.</li>
            <li>Diğer talepler için: {site.privacyContact}</li>
        </ul>
    </article>
