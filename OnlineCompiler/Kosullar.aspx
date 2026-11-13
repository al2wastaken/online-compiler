<%@ Page Title="Kullanım Koşulları" Language="C#" MasterPageFile="~/Site.Master" AutoEventWireup="true" CodeBehind="Kosullar.aspx.cs" Inherits="OnlineCompiler.TermsPage" %>

<asp:Content ID="BodyContent" ContentPlaceHolderID="MainContent" runat="server">
    <%-- Kullanım koşulları. Site sahibi adı ve iletişim adresi Gizlilik.aspx ile aynı ayarlardan (PrivacyOwner /
         PrivacyContact) gelir. Google OAuth izin ekranındaki "Terms of service" bağlantısı bu sayfayı gösterir. --%>
    <article class="legal-wrap panel">
        <h1>Kullanım Koşulları</h1>
        <p class="subtitle">Son güncelleme: <%: LastUpdated %></p>

        <h2>Hizmet</h2>
        <p>Online Compiler (<%: Owner %> tarafından işletilir), tarayıcıda Python, C, C++, Java, C# ve JavaScript (Node.js) kodu
            yazıp çalıştırmanızı sağlayan ücretsiz bir eğitim aracıdır. Siteyi kullanarak bu koşulları kabul etmiş olursunuz.
            Kişisel verilerin nasıl işlendiği <a runat="server" href="~/Gizlilik">Gizlilik ve Aydınlatma Metni</a>'nde anlatılır.</p>

        <h2>Hesap</h2>
        <ul>
            <li>Kod çalıştırmak için hesap gerekmez. Hesap açarsanız workspace'leriniz sunucuda saklanır.</li>
            <li>Kullanıcı adı ve şifre ile ya da bağladığınız Google hesabıyla giriş yapabilirsiniz. Hesabınızın ve şifrenizin
                güvenliğinden siz sorumlusunuz; şifrenizi başkalarıyla paylaşmayın.</li>
            <li>Hesabınızı istediğiniz zaman <a runat="server" href="~/Hesap">Hesabım</a> sayfasından kalıcı olarak silebilirsiniz.</li>
        </ul>

        <h2>Kabul edilebilir kullanım</h2>
        <p>Kodunuz ağ erişimi olmayan, süre, bellek ve işlemci sınırları konmuş yalıtılmış konteynerlerde çalışır. Aşağıdakiler yasaktır:</p>
        <ul>
            <li>Konteynerden çıkmaya, sunucuya, diğer kullanıcılara veya sitenin altyapısına erişmeye ya da zarar vermeye çalışmak
                (güvenlik açığı bulduysanız lütfen bildirin, kullanmayın);</li>
            <li>Kripto para madenciliği, hizmeti bilerek aşırı yüklemek, kullanım sınırlarını ve yapay zekâ kotasını otomatik
                araçlarla veya çok sayıda hesapla aşmaya çalışmak;</li>
            <li>Yasa dışı, başkalarının haklarını ihlal eden veya zararlı yazılım niteliğindeki içerikleri saklamak ya da üretmek.</li>
        </ul>
        <p>Bu kurallara uyulmadığında hesap ve içerik önceden haber verilmeden kapatılabilir veya silinebilir; erişim
            engellenebilir.</p>

        <h2>İçerik ve yapay zekâ</h2>
        <ul>
            <li>Yazdığınız kod ve workspace'ler sizindir. Site, bunları yalnızca hizmeti sunmak için (saklamak, çalıştırmak ve
                istediğinizde yapay zekâya göndermek) kullanır.</li>
            <li>AI Chat Google Gemini ile çalışır. Yapay zekânın yazdığı kod, açıklamalar ve "program hatasız çalıştı" sonucu hatalı
                veya eksik olabilir; önerilen değişiklikleri uygulamadan önce kontrol etmek sizin sorumluluğunuzdadır. Gizli veya
                kişisel bilgi içeren dosyalarda kullanmayın.</li>
        </ul>

        <h2>Sorumluluğun sınırı</h2>
        <p>Hizmet bir ders projesi olarak "olduğu gibi" ve ücretsiz sunulur; kesintisiz veya hatasız çalışacağı garanti edilmez.
            Önemli kodlarınızın yedeğini kendiniz alın (<em>Hesabım → Verilerimi indir</em>). Yürürlükteki mevzuatın izin verdiği
            ölçüde, hizmetin kullanımından veya kullanılamamasından doğan veri kaybı ve diğer zararlardan site işletmecisi sorumlu
            tutulamaz.</p>

        <h2>Değişiklikler</h2>
        <p>Hizmet ve bu koşullar zaman zaman değişebilir; güncel metin her zaman bu sayfadadır ve tarihi yukarıda yazar. Değişiklikten
            sonra siteyi kullanmaya devam etmeniz yeni koşulları kabul ettiğiniz anlamına gelir.</p>

        <h2>Uygulanacak hukuk ve iletişim</h2>
        <p>Bu koşullar Türkiye Cumhuriyeti kanunlarına tabidir. Sorular ve bildirimler için: <%: Contact %></p>
    </article>
</asp:Content>
