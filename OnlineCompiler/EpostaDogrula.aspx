<%@ Page Title="E-posta doğrulama" Language="C#" MasterPageFile="~/Site.Master" AutoEventWireup="true" CodeBehind="EpostaDogrula.aspx.cs" Inherits="OnlineCompiler.EmailVerifyPage" %>

<asp:Content ID="BodyContent" ContentPlaceHolderID="MainContent" runat="server">
    <%-- E-posta adresi belirleme ve doğrulama (Security/EmailVerification.cs). Adresi doğrulanmamış kullanıcılar diğer
         sayfalardan buraya yönlendirilir. Adres varsa ve bekleyen kod yoksa sayfa açılınca kod kendiliğinden gönderilir. --%>
    <div class="auth-wrap">
        <div class="panel auth-card">
            <h1>E-posta doğrulama</h1>

            <asp:Panel ID="SuccessPanel" runat="server" CssClass="alert alert-success" Visible="false" EnableViewState="false">
                <asp:Literal ID="SuccessText" runat="server" Mode="Encode" />
            </asp:Panel>
            <asp:Panel ID="ErrorPanel" runat="server" CssClass="alert alert-danger" Visible="false" EnableViewState="false">
                <asp:Literal ID="ErrorText" runat="server" Mode="Encode" />
            </asp:Panel>
            <%-- Yalnızca geliştirmede ve SMTP ayarlı değilken: kod e-posta yerine uygulama günlüğüne yazılır --%>
            <asp:Panel ID="DevPanel" runat="server" CssClass="alert alert-warning" Visible="false" EnableViewState="false">
                SMTP ayarlı değil (geliştirme ortamı): e-posta gönderilmez, doğrulama kodları uygulama günlüğüne
                (<code>App_Data\Logs</code>) yazılır.
            </asp:Panel>

            <%-- Adres doğrulandı --%>
            <asp:PlaceHolder ID="VerifiedView" runat="server" Visible="false">
                <p class="subtitle">E-posta adresiniz (<strong><asp:Literal ID="VerifiedEmailText" runat="server" Mode="Encode" /></strong>)
                    doğrulandı.</p>
                <a class="btn btn-primary w-100" runat="server" href="~/">Editöre git</a>
            </asp:PlaceHolder>

            <%-- Adres var, doğrulanmamış: kod girişi --%>
            <asp:PlaceHolder ID="CodeView" runat="server" Visible="false">
                <p class="subtitle">Devam etmek için e-posta adresinizi doğrulamanız gerekiyor.
                    <asp:Literal ID="CodeStatusText" runat="server" Mode="Encode" /></p>
                <asp:Panel runat="server" DefaultButton="VerifyButton">
                    <div class="mb-3">
                        <asp:Label runat="server" AssociatedControlID="CodeBox" CssClass="form-label" Text="Doğrulama kodu" />
                        <asp:TextBox ID="CodeBox" runat="server" CssClass="form-control" MaxLength="12" autocomplete="one-time-code"
                            inputmode="numeric" placeholder="6 haneli kod" />
                        <asp:RequiredFieldValidator runat="server" ControlToValidate="CodeBox" ValidationGroup="Code" Display="Dynamic"
                            CssClass="text-danger small" ErrorMessage="Kodu girin." />
                    </div>
                    <asp:Button ID="VerifyButton" runat="server" Text="Doğrula" CssClass="btn btn-primary w-100 mb-2"
                        ValidationGroup="Code" OnClick="VerifyButton_Click" />
                </asp:Panel>
                <asp:Button ID="ResendButton" runat="server" Text="Yeni kod gönder" CssClass="btn btn-ghost w-100"
                    CausesValidation="false" OnClick="ResendButton_Click" />
                <p class="form-text mt-3">Kod gelmediyse istenmeyen (spam) klasörünü kontrol edin. Adres yanlışsa aşağıdan değiştirebilirsiniz.</p>
            </asp:PlaceHolder>

            <%-- Adres girme / değiştirme --%>
            <asp:PlaceHolder ID="EmailView" runat="server" Visible="false">
                <asp:Literal ID="EmailIntroText" runat="server" Mode="Encode" />
                <asp:Panel runat="server" DefaultButton="SaveEmailButton" CssClass="mt-3">
                    <div class="mb-3">
                        <asp:Label runat="server" AssociatedControlID="EmailBox" CssClass="form-label" Text="E-posta adresi" />
                        <asp:TextBox ID="EmailBox" runat="server" TextMode="Email" CssClass="form-control" MaxLength="254" autocomplete="email" />
                        <asp:RequiredFieldValidator runat="server" ControlToValidate="EmailBox" ValidationGroup="Email" Display="Dynamic"
                            CssClass="text-danger small" ErrorMessage="E-posta adresi gerekli." />
                    </div>
                    <asp:Button ID="SaveEmailButton" runat="server" Text="Kaydet ve kod gönder" CssClass="btn btn-primary w-100"
                        ValidationGroup="Email" OnClick="SaveEmailButton_Click" />
                </asp:Panel>
            </asp:PlaceHolder>

            <p class="auth-footer">E-posta adresiniz hesabınızı doğrulamak için kullanılır; reklam veya bülten gönderilmez
                (<a runat="server" href="~/Gizlilik">Gizlilik</a>). Hesabınızı silmek veya verilerinizi indirmek için
                <a runat="server" href="~/Hesap">Hesabım</a>.</p>
        </div>
    </div>
</asp:Content>
