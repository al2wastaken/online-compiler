<%@ Page Title="Hesabım" Language="C#" MasterPageFile="~/Site.Master" AutoEventWireup="true" CodeBehind="Hesap.aspx.cs" Inherits="OnlineCompiler.AccountPage" %>

<asp:Content ID="BodyContent" ContentPlaceHolderID="MainContent" runat="server">
    <%-- Hesap yönetimi: e-posta, Google, şifre değiştirme (e-posta koduyla, SifremiUnuttum sayfasında), verilerimi indir,
         hesabı sil (KVKK). Her bölüm ayrı formdur (ValidationGroup); şifre isteyen işlemler kullanıcı adı başına hatalı
         deneme sınırına tabidir. --%>
    <div class="account-wrap">
        <h1>Hesabım</h1>

        <asp:Panel ID="SuccessPanel" runat="server" CssClass="alert alert-success" Visible="false" EnableViewState="false">
            <asp:Literal ID="SuccessText" runat="server" Mode="Encode" />
        </asp:Panel>
        <asp:Panel ID="ErrorPanel" runat="server" CssClass="alert alert-danger" Visible="false" EnableViewState="false">
            <asp:Literal ID="ErrorText" runat="server" Mode="Encode" />
        </asp:Panel>

        <section class="panel account-card">
            <h2>Hesap bilgileri</h2>
            <dl class="account-facts">
                <dt>Kullanıcı adı</dt><dd><asp:Literal ID="UsernameText" runat="server" Mode="Encode" /></dd>
                <dt>E-posta</dt><dd><asp:Literal ID="EmailText" runat="server" Mode="Encode" /></dd>
                <dt>Kayıt tarihi</dt><dd><asp:Literal ID="CreatedText" runat="server" Mode="Encode" /></dd>
                <dt>Workspace</dt><dd><asp:Literal ID="WorkspaceCountText" runat="server" Mode="Encode" /></dd>
            </dl>
        </section>

        <%-- E-posta adresi (Security/EmailVerification.cs). Değiştirmek şifre ister; yeni adres doğrulanana kadar
             kullanıcı EpostaDogrula sayfasına yönlendirilir. --%>
        <section class="panel account-card" id="eposta">
            <h2>E-posta adresi</h2>
            <p class="subtitle">Adresinizi değiştirirseniz yeni adrese bir doğrulama kodu gönderilir; kodu girene kadar siteyi
                kullanmak için önce adresi doğrulamanız istenir.</p>
            <p class="account-status"><asp:Literal ID="EmailStatusText" runat="server" Mode="Encode" />
                <asp:HyperLink ID="EmailVerifyLink" runat="server" NavigateUrl="~/EpostaDogrula" Text="Şimdi doğrula" Visible="false" /></p>
            <div class="mb-3">
                <asp:Label runat="server" AssociatedControlID="NewEmailBox" CssClass="form-label" Text="Yeni e-posta adresi" />
                <asp:TextBox ID="NewEmailBox" runat="server" TextMode="Email" CssClass="form-control" MaxLength="254" autocomplete="email" />
                <asp:RequiredFieldValidator runat="server" ControlToValidate="NewEmailBox" ValidationGroup="Email" Display="Dynamic"
                    CssClass="text-danger small" ErrorMessage="Yeni adresi girin." />
            </div>
            <div class="mb-3">
                <asp:Label runat="server" AssociatedControlID="EmailPasswordBox" CssClass="form-label" Text="Şifreniz" />
                <asp:TextBox ID="EmailPasswordBox" runat="server" TextMode="Password" CssClass="form-control" MaxLength="128" autocomplete="current-password" />
                <asp:RequiredFieldValidator runat="server" ControlToValidate="EmailPasswordBox" ValidationGroup="Email" Display="Dynamic"
                    CssClass="text-danger small" ErrorMessage="Şifrenizi girin." />
            </div>
            <asp:Button ID="EmailButton" runat="server" CssClass="btn btn-primary" Text="Adresi değiştir"
                ValidationGroup="Email" OnClick="EmailButton_Click" />
        </section>

        <%-- Google ile giriş (Security/GoogleAuth.cs). Google girişi kapalıysa yalnızca bağlı bir hesap varken
             (bağlantıyı kaldırabilmek için) gösterilir. --%>
        <asp:PlaceHolder ID="GoogleSection" runat="server">
        <section class="panel account-card" id="google">
            <h2>Google hesabı</h2>
            <p class="subtitle">Bağlı Google hesabınızla giriş sayfasındaki <strong>Google ile devam et</strong> düğmesinden giriş
                yapabilirsiniz. Kullanıcı adı ve şifrenizle giriş de çalışmaya devam eder.</p>
            <p class="account-status"><asp:Literal ID="GoogleStatusText" runat="server" Mode="Encode" /></p>
            <asp:PlaceHolder ID="GoogleLinkPanel" runat="server">
                <a class="btn btn-primary" href="<%: ResolveUrl("~/GoogleLogin.ashx?mode=link") %>">Google hesabını bağla</a>
            </asp:PlaceHolder>
            <asp:PlaceHolder ID="GoogleUnlinkPanel" runat="server">
                <div class="mb-3">
                    <asp:Label runat="server" AssociatedControlID="GooglePasswordBox" CssClass="form-label" Text="Şifreniz" />
                    <asp:TextBox ID="GooglePasswordBox" runat="server" TextMode="Password" CssClass="form-control" MaxLength="128" autocomplete="current-password" />
                    <asp:RequiredFieldValidator runat="server" ControlToValidate="GooglePasswordBox" ValidationGroup="Google" Display="Dynamic"
                        CssClass="text-danger small" ErrorMessage="Şifrenizi girin." />
                </div>
                <asp:Button ID="GoogleUnlinkButton" runat="server" CssClass="btn btn-ghost" Text="Google bağlantısını kaldır"
                    ValidationGroup="Google" OnClick="GoogleUnlinkButton_Click" />
            </asp:PlaceHolder>
        </section>
        </asp:PlaceHolder>

        <%-- Şifre değiştirme e-posta koduyla yapılır (Security/PasswordReset.cs): giriş yapılmış olsa bile kod istenir.
             Şifre değişince bu tarayıcınınki dahil bütün oturumlar kapanır ve bu tarayıcıda yeni oturum açılır. --%>
        <section class="panel account-card" id="sifre">
            <h2>Şifre değiştir</h2>
            <p class="subtitle">Şifrenizi değiştirmek için doğrulanmış e-posta adresinize 6 haneli bir kod gönderilir. Şifre
                değişince hesabınızdaki <strong>bütün oturumlar</strong> kapatılır; diğer cihazlarda yeniden giriş yapmanız gerekir.</p>
            <a class="btn btn-primary" runat="server" href="~/SifremiUnuttum">Şifre değiştir</a>
        </section>

        <section class="panel account-card">
            <h2>Verilerim</h2>
            <p class="subtitle">Hesabınızla ilgili sakladığımız her şeyin (kullanıcı adı, e-posta adresi, workspace'ler ve dosyaları, yapay zekâ
                kullanım kayıtları) bir kopyasını JSON dosyası olarak indirin. Ayrıntılar:
                <a runat="server" href="~/Gizlilik">Gizlilik ve Aydınlatma Metni</a>.</p>
            <asp:Button ID="ExportButton" runat="server" CssClass="btn btn-ghost" Text="Verilerimi indir"
                CausesValidation="false" OnClick="ExportButton_Click" />
        </section>

        <section class="panel account-card account-danger">
            <h2>Hesabı sil</h2>
            <p class="subtitle">Hesabınız, tüm workspace'leriniz ve dosyalarınız, oturumlarınız ve yapay zekâ kullanım kayıtlarınız
                <strong>kalıcı olarak</strong> silinir. Bu işlem geri alınamaz.</p>
            <div class="mb-3">
                <asp:Label runat="server" AssociatedControlID="DeletePasswordBox" CssClass="form-label" Text="Şifreniz" />
                <asp:TextBox ID="DeletePasswordBox" runat="server" TextMode="Password" CssClass="form-control" MaxLength="128" autocomplete="current-password" />
                <asp:RequiredFieldValidator runat="server" ControlToValidate="DeletePasswordBox" ValidationGroup="Delete" Display="Dynamic"
                    CssClass="text-danger small" ErrorMessage="Şifrenizi girin." />
            </div>
            <div class="form-check mb-3">
                <asp:CheckBox ID="DeleteConfirmBox" runat="server" CssClass="form-check-input-wrap" />
                <asp:Label runat="server" AssociatedControlID="DeleteConfirmBox" CssClass="form-check-label" Text="Hesabımın ve tüm verilerimin kalıcı olarak silineceğini anlıyorum." />
            </div>
            <asp:Button ID="DeleteButton" runat="server" CssClass="btn btn-danger" Text="Hesabımı kalıcı olarak sil"
                ValidationGroup="Delete" OnClick="DeleteButton_Click" />
        </section>
    </div>
</asp:Content>
