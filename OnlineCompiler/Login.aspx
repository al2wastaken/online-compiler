<%@ Page Title="Giriş" Language="C#" MasterPageFile="~/Site.Master" AutoEventWireup="true" CodeBehind="Login.aspx.cs" Inherits="OnlineCompiler.LoginPage" %>

<asp:Content ID="BodyContent" ContentPlaceHolderID="MainContent" runat="server">
    <div class="auth-wrap">
        <div class="panel auth-card">
            <h1>Hesabınıza giriş</h1>
            <p class="subtitle">Giriş yaptığınızda workspace'leriniz buluta kaydedilir ve sonraki girişlerinizde otomatik yüklenir.</p>

            <asp:Panel ID="InfoPanel" runat="server" CssClass="alert alert-success" Visible="false" EnableViewState="false">
                Şifreniz değiştirildi; yeni şifrenizle giriş yapın. Kurtarma kodunuz kullanıldı: girişten sonra
                <strong>Hesabım</strong> sayfasından yenisini oluşturun.
            </asp:Panel>
            <asp:Panel ID="MessagePanel" runat="server" CssClass="alert alert-danger" Visible="false" EnableViewState="false">
                <asp:Literal ID="MessageText" runat="server" Mode="Encode" />
            </asp:Panel>

            <%-- "Google ile devam et" (Security/GoogleAuth.cs). Anahtarlar Secrets.config'te yoksa hiçbir şey yazılmaz. --%>
            <%= OnlineCompiler.Security.GoogleAuth.ButtonHtml(Request) %>

            <asp:Panel runat="server" DefaultButton="LoginButton">
                <div class="mb-3">
                    <asp:Label runat="server" AssociatedControlID="UsernameBox" CssClass="form-label" Text="Kullanıcı adı" />
                    <asp:TextBox ID="UsernameBox" runat="server" CssClass="form-control" MaxLength="30" autocomplete="username" />
                    <asp:RequiredFieldValidator runat="server" ControlToValidate="UsernameBox" Display="Dynamic"
                        CssClass="text-danger small" ErrorMessage="Kullanıcı adı gerekli." />
                </div>
                <div class="mb-3">
                    <asp:Label runat="server" AssociatedControlID="PasswordBox" CssClass="form-label" Text="Şifre" />
                    <asp:TextBox ID="PasswordBox" runat="server" TextMode="Password" CssClass="form-control" MaxLength="128" autocomplete="current-password" />
                    <asp:RequiredFieldValidator runat="server" ControlToValidate="PasswordBox" Display="Dynamic"
                        CssClass="text-danger small" ErrorMessage="Şifre gerekli." />
                </div>
                <asp:Button ID="LoginButton" runat="server" Text="Giriş yap" CssClass="btn btn-primary w-100" OnClick="LoginButton_Click" />
            </asp:Panel>

            <p class="auth-footer">
                Hesabınız yok mu? <a runat="server" href="~/Register">Hesap oluşturun</a><br />
                <a runat="server" href="~/SifremiUnuttum">Şifremi unuttum</a>
            </p>
        </div>
    </div>
</asp:Content>
