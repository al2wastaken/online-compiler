<%@ Page Title="Gizlilik ve Aydınlatma Metni" Language="C#" MasterPageFile="~/Site.Master" AutoEventWireup="true" CodeBehind="Gizlilik.aspx.cs" Inherits="OnlineCompiler.PrivacyPage" %>

<asp:Content ID="BodyContent" ContentPlaceHolderID="MainContent" runat="server">
    <%-- KVKK (6698 sayılı Kanun) md. 10 kapsamında aydınlatma metni. Veri sorumlusu adı ve iletişim adresi web.config'teki
         PrivacyOwner / PrivacyContact ayarlarından gelir (kurulum script'i sorar). --%>
    <article class="legal-wrap panel">
        <h1>Gizlilik ve Aydınlatma Metni</h1>
        <p class="subtitle">Son güncelleme: <%: LastUpdated %></p>

        <h2>Veri sorumlusu</h2>
        <p><%: Owner %>. İletişim: <%: Contact %></p>

        <h2>Hangi verileri işliyoruz?</h2>
        <table class="table legal-table">
            <thead><tr><th>Veri</th><th>Ne zaman</th><th>Amaç</th><th>Saklama süresi</th></tr></thead>
            <tbody>
                <tr><td>Kullanıcı adı, şifrenin özeti (şifrenin kendisi saklanmaz), kayıt tarihi, kurtarma kodunun özeti</td>
                    <td>Hesap açınca</td><td>Hesabın oluşturulması ve girişin sağlanması</td><td>Hesap silinene kadar</td></tr>
                <tr><td>Workspace'ler ve dosyaların içeriği</td>
                    <td>Giriş yapmışken kaydedince</td><td>Kodlarınızın saklanması (hizmetin kendisi)</td><td>Siz silene veya hesap silinene kadar</td></tr>
                <tr><td>Oturum kaydı (rastgele anahtarın özeti, açılış zamanı)</td>
                    <td>Giriş yapınca</td><td>Güvenli oturum, çıkışta oturumun kapatılması</td><td>Çıkışa kadar, en fazla 7 gün</td></tr>
                <tr><td>IP adresi, tarayıcı parmak izinin özeti (ekran, saat dilimi, dil, grafik kartı gibi özelliklerden hesaplanan
                        tek yönlü SHA-256 özeti), cihaz çerezi, kullanım zamanı</td>
                    <td>Yapay zekâ özelliğini kullanınca</td><td>Kullanım hakkının (kota) uygulanması ve kötüye kullanımın önlenmesi</td><td><%: AiRetentionDays %> gün</td></tr>
                <tr><td>Çalıştırdığınız kod, girdiler ve çıktılar</td>
                    <td>"Çalıştır"a basınca</td><td>Kodun çalıştırılması</td><td>Saklanmaz; çalışma bitince silinir</td></tr>
                <tr><td>Hata ve güvenlik günlükleri (zaman, adres, IP; kod ve şifre yazılmaz)</td>
                    <td>Hata veya güvenlik olayında</td><td>Hizmetin güvenliği ve sorunların giderilmesi</td><td><%: LogRetentionDays %> gün</td></tr>
            </tbody>
        </table>
        <p>Hukuki sebepler (KVKK md. 5/2): sözleşmenin kurulması ve ifası (hesap, workspace'ler), meşru menfaat (güvenlik, kötüye kullanımın
            önlenmesi, kota). Kişisel verileriniz pazarlama amacıyla kullanılmaz ve satılmaz.</p>

        <h2>Verilerin aktarıldığı hizmetler</h2>
        <ul>
            <li><strong>Google (Gemini API)</strong> — "AI ile yaz" özelliğini kullandığınızda, açık workspace'in dosyaları ve yazdığınız
                yönerge kodu üretmek için Google'a gönderilir (yurt dışına aktarım). Bu özellik isteğe bağlıdır; kullanmazsanız
                hiçbir veri gönderilmez. Gizli bilgi içeren dosyalarda kullanmayın.</li>
            <li><strong>Cloudflare</strong> — site Cloudflare üzerinden yayınlanır (güvenlik ve hız); bağlantı bilgileriniz (IP adresi
                gibi) Cloudflare'dan geçer. Kayıt ve şifre sıfırlamada Cloudflare Turnstile ("robot değilim" doğrulaması) kullanılır.</li>
        </ul>

        <h2>Çerezler ve tarayıcı depolaması</h2>
        <table class="table legal-table">
            <thead><tr><th>Ad</th><th>Amaç</th><th>Süre</th></tr></thead>
            <tbody>
                <tr><td><code>.OnlineCompilerAuth</code></td><td>Giriş oturumu (zorunlu)</td><td>Tarayıcı kapanana / çıkışa kadar</td></tr>
                <tr><td><code>__AntiXsrfToken</code></td><td>Sahte form gönderimine karşı güvenlik (zorunlu)</td><td>Tarayıcı kapanana kadar</td></tr>
                <tr><td><code>oc_ai_device</code></td><td>Yapay zekâ kullanım hakkının uygulanması</td><td>1 yıl</td></tr>
                <tr><td>Cloudflare çerezleri (ör. <code>__cf_bm</code>)</td><td>Bot ve saldırı koruması (Cloudflare)</td><td>Kısa süreli</td></tr>
                <tr><td>Tarayıcı depolaması (localStorage)</td><td>Giriş yapmadan oluşturduğunuz workspace'ler, tema ve panel boyutları;
                    yalnızca sizin tarayıcınızda kalır, sunucuya gönderilmez</td><td>Siz silene kadar</td></tr>
            </tbody>
        </table>
        <p>Reklam veya izleme (analytics) çerezi kullanılmaz.</p>

        <h2>Haklarınız (KVKK md. 11)</h2>
        <p>Verilerinizin işlenip işlenmediğini öğrenme, bilgi talep etme, düzeltilmesini veya silinmesini isteme, itiraz etme ve zarara
            uğramanız hâlinde tazminat talep etme haklarına sahipsiniz.</p>
        <ul>
            <li><strong>Verilerinizin kopyası:</strong> giriş yapıp <a runat="server" href="~/Hesap">Hesabım</a> → <em>Verilerimi indir</em>.</li>
            <li><strong>Silme:</strong> <a runat="server" href="~/Hesap">Hesabım</a> → <em>Hesabı sil</em>; hesap, workspace'ler, oturumlar ve
                yapay zekâ kayıtları kalıcı olarak silinir.</li>
            <li>Diğer talepler için: <%: Contact %></li>
        </ul>
    </article>
</asp:Content>
