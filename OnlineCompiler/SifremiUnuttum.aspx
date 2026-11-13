<%@ Page Title="Şifremi unuttum" Language="C#" MasterPageFile="~/Site.Master" AutoEventWireup="true" CodeBehind="SifremiUnuttum.aspx.cs" Inherits="OnlineCompiler.ForgotPasswordPage" %>

<asp:Content ID="BodyContent" ContentPlaceHolderID="MainContent" runat="server">
    <%-- E-posta koduyla şifre sıfırlama / değiştirme (Security/PasswordReset.cs). Giriş yapılmamışsa "Şifremi unuttum",
         giriş yapılmışsa Hesabım'daki "Şifre değiştir" buraya gelir. Üç adım: kod iste → kodu doğrula → yeni şifre.
         Şifre değişince hesabın bütün oturumları kapatılır, bu tarayıcıda yeni oturum açılır. --%>
    <div class="auth-wrap">
        <div class="panel auth-card">
            <h1><asp:Literal ID="HeadingText" runat="server" Text="Şifremi unuttum" /></h1>

            <asp:Panel ID="InfoPanel" runat="server" CssClass="alert alert-success" Visible="false" EnableViewState="false">
                <asp:Literal ID="InfoText" runat="server" Mode="Encode" />
            </asp:Panel>
            <asp:Panel ID="MessagePanel" runat="server" CssClass="alert alert-danger" Visible="false" EnableViewState="false">
                <asp:Literal ID="MessageText" runat="server" Mode="Encode" />
            </asp:Panel>
            <%-- Yalnızca geliştirmede ve SMTP ayarlı değilken --%>
            <asp:Panel ID="DevPanel" runat="server" CssClass="alert alert-warning" Visible="false" EnableViewState="false">
                SMTP ayarlı değil (geliştirme ortamı): e-posta gönderilmez, kod uygulama günlüğüne
                (<code>App_Data\Logs</code>) yazılır.
            </asp:Panel>

            <%-- 1. adım: kod iste --%>
            <asp:PlaceHolder ID="RequestView" runat="server">
                <asp:PlaceHolder ID="GuestRequest" runat="server">
                    <p class="subtitle">Hesabınızın doğrulanmış e-posta adresini girin; şifrenizi yenilemek için 6 haneli bir kod gönderelim.</p>
                    <asp:Panel runat="server" DefaultButton="SendButton">
                        <div class="mb-3">
                            <asp:Label runat="server" AssociatedControlID="EmailBox" CssClass="form-label" Text="E-posta adresi" />
                            <asp:TextBox ID="EmailBox" runat="server" TextMode="Email" CssClass="form-control" MaxLength="254" autocomplete="email" />
                            <asp:RequiredFieldValidator runat="server" ControlToValidate="EmailBox" ValidationGroup="Request" Display="Dynamic"
                                CssClass="text-danger small" ErrorMessage="E-posta adresi gerekli." />
                        </div>
                        <%= OnlineCompiler.Security.Turnstile.WidgetHtml %>
                        <asp:Button ID="SendButton" runat="server" Text="Kod gönder" CssClass="btn btn-primary w-100"
                            ValidationGroup="Request" OnClick="SendButton_Click" />
                    </asp:Panel>
                </asp:PlaceHolder>
                <asp:PlaceHolder ID="UserRequest" runat="server" Visible="false">
                    <p class="subtitle">Güvenliğiniz için şifre değiştirmeden önce e-posta adresinizi doğrulamanız gerekiyor.
                        <strong><asp:Literal ID="UserEmailText" runat="server" Mode="Encode" /></strong> adresine 6 haneli bir kod göndereceğiz.</p>
                    <asp:Button ID="UserSendButton" runat="server" Text="Kod gönder" CssClass="btn btn-primary w-100"
                        CausesValidation="false" OnClick="SendButton_Click" />
                </asp:PlaceHolder>
            </asp:PlaceHolder>

            <%-- 2. adım: kodu doğrula --%>
            <asp:PlaceHolder ID="CodeView" runat="server" Visible="false">
                <p class="subtitle"><asp:Literal ID="CodeIntroText" runat="server" Mode="Encode" /></p>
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
                <asp:Button ID="ResendButton" runat="server" Text="Yeni kod iste" CssClass="btn btn-ghost w-100"
                    CausesValidation="false" OnClick="ResendButton_Click" />
                <p class="form-text mt-3">Kod gelmediyse istenmeyen (spam) klasörünü kontrol edin. Kod <%: OnlineCompiler.Security.PasswordReset.CodeMinutes %>
                    dakika geçerlidir.</p>
            </asp:PlaceHolder>

            <%-- 3. adım: yeni şifre --%>
            <asp:PlaceHolder ID="PasswordView" runat="server" Visible="false">
                <p class="subtitle">E-posta adresiniz doğrulandı. Yeni şifrenizi belirleyin; kaydedince hesabınızdaki
                    <strong>bütün oturumlar kapatılır</strong> (diğer cihazlarda yeniden giriş gerekir).</p>
                <asp:Panel runat="server" DefaultButton="SaveButton">
                    <div class="mb-3">
                        <asp:Label runat="server" AssociatedControlID="PasswordBox" CssClass="form-label" Text="Yeni şifre" />
                        <asp:TextBox ID="PasswordBox" runat="server" TextMode="Password" CssClass="form-control" MaxLength="128" autocomplete="new-password" />
                        <asp:RegularExpressionValidator runat="server" ControlToValidate="PasswordBox" ValidationGroup="Password" Display="Dynamic"
                            ValidationExpression="^[\s\S]{8,128}$" CssClass="text-danger small" ErrorMessage="Şifre 8-128 karakter olmalı." />
                        <asp:RequiredFieldValidator runat="server" ControlToValidate="PasswordBox" ValidationGroup="Password" Display="Dynamic"
                            CssClass="text-danger small" ErrorMessage="Yeni şifre gerekli." />
                    </div>
                    <div class="mb-3">
                        <asp:Label runat="server" AssociatedControlID="ConfirmBox" CssClass="form-label" Text="Yeni şifre (tekrar)" />
                        <asp:TextBox ID="ConfirmBox" runat="server" TextMode="Password" CssClass="form-control" MaxLength="128" autocomplete="new-password" />
                        <asp:CompareValidator runat="server" ControlToValidate="ConfirmBox" ControlToCompare="PasswordBox" ValidationGroup="Password"
                            Display="Dynamic" CssClass="text-danger small" ErrorMessage="Şifreler eşleşmiyor." />
                    </div>
                    <asp:Button ID="SaveButton" runat="server" Text="Şifreyi kaydet" CssClass="btn btn-primary w-100"
                        ValidationGroup="Password" OnClick="SaveButton_Click" />
                </asp:Panel>
            </asp:PlaceHolder>

            <p class="auth-footer">
                <asp:PlaceHolder ID="GuestFooter" runat="server">
                    Şifre yalnızca hesabın <strong>doğrulanmış</strong> e-posta adresiyle sıfırlanabilir.
                    <a runat="server" href="~/Login">Girişe dön</a>
                </asp:PlaceHolder>
                <asp:PlaceHolder ID="UserFooter" runat="server" Visible="false">
                    <a runat="server" href="~/Hesap">Hesabım'a dön</a>
                </asp:PlaceHolder>
            </p>
        </div>
    </div>
</asp:Content>
