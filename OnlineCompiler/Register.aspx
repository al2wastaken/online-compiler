<%@ Page Title="Hesap oluştur" Language="C#" MasterPageFile="~/Site.Master" AutoEventWireup="true" CodeBehind="Register.aspx.cs" Inherits="OnlineCompiler.RegisterPage" %>

<asp:Content ID="BodyContent" ContentPlaceHolderID="MainContent" runat="server">
    <div class="auth-wrap">
        <div class="panel auth-card">
            <h1>Yeni hesap</h1>
            <p class="subtitle">Hesap açtığınızda workspace'leriniz buluta kaydedilir. Bu tarayıcıda oluşturduklarınız da hesabınıza aktarılır.</p>

            <asp:Panel ID="MessagePanel" runat="server" CssClass="alert alert-danger" Visible="false" EnableViewState="false">
                <asp:Literal ID="MessageText" runat="server" Mode="Encode" />
            </asp:Panel>

            <%-- "Google ile devam et": hesap yoksa GoogleKayit sayfasında kullanıcı adı ve şifre seçilir --%>
            <%= OnlineCompiler.Security.GoogleAuth.ButtonHtml(Request) %>

            <asp:Panel runat="server" DefaultButton="RegisterButton">
                <div class="mb-3">
                    <asp:Label runat="server" AssociatedControlID="UsernameBox" CssClass="form-label" Text="Kullanıcı adı" />
                    <asp:TextBox ID="UsernameBox" runat="server" CssClass="form-control" MaxLength="30" autocomplete="username" />
                    <div class="form-text">3-30 karakter: harf, rakam, nokta, alt çizgi, tire.</div>
                    <asp:RequiredFieldValidator runat="server" ControlToValidate="UsernameBox" Display="Dynamic"
                        CssClass="text-danger small" ErrorMessage="Kullanıcı adı gerekli." />
                    <asp:RegularExpressionValidator runat="server" ControlToValidate="UsernameBox" Display="Dynamic"
                        ValidationExpression="^[A-Za-z0-9_.\-]{3,30}$" CssClass="text-danger small"
                        ErrorMessage="Kullanıcı adı 3-30 karakter olmalı; yalnızca harf, rakam, . _ - kullanılabilir." />
                </div>
                <div class="mb-3">
                    <asp:Label runat="server" AssociatedControlID="EmailBox" CssClass="form-label" Text="E-posta adresi" />
                    <asp:TextBox ID="EmailBox" runat="server" TextMode="Email" CssClass="form-control" MaxLength="254" autocomplete="email" />
                    <div class="form-text">Adresinize 6 haneli bir doğrulama kodu göndereceğiz.</div>
                    <asp:RequiredFieldValidator runat="server" ControlToValidate="EmailBox" Display="Dynamic"
                        CssClass="text-danger small" ErrorMessage="E-posta adresi gerekli." />
                    <asp:RegularExpressionValidator runat="server" ControlToValidate="EmailBox" Display="Dynamic"
                        ValidationExpression="^\s*[^@\s]+@[^@\s]+\.[^@\s]+\s*$" CssClass="text-danger small"
                        ErrorMessage="Geçerli bir e-posta adresi girin (ör. ad@ornek.com)." />
                </div>
                <div class="mb-3">
                    <asp:Label runat="server" AssociatedControlID="PasswordBox" CssClass="form-label" Text="Şifre" />
                    <asp:TextBox ID="PasswordBox" runat="server" TextMode="Password" CssClass="form-control" MaxLength="128" autocomplete="new-password" />
                    <div class="form-text">En az 8 karakter.</div>
                    <asp:RequiredFieldValidator runat="server" ControlToValidate="PasswordBox" Display="Dynamic"
                        CssClass="text-danger small" ErrorMessage="Şifre gerekli." />
                    <asp:RegularExpressionValidator runat="server" ControlToValidate="PasswordBox" Display="Dynamic"
                        ValidationExpression="^[\s\S]{8,128}$" CssClass="text-danger small"
                        ErrorMessage="Şifre 8-128 karakter olmalı." />
                </div>
                <div class="mb-3">
                    <asp:Label runat="server" AssociatedControlID="ConfirmBox" CssClass="form-label" Text="Şifre (tekrar)" />
                    <asp:TextBox ID="ConfirmBox" runat="server" TextMode="Password" CssClass="form-control" MaxLength="128" autocomplete="new-password" />
                    <asp:CompareValidator runat="server" ControlToValidate="ConfirmBox" ControlToCompare="PasswordBox" Display="Dynamic"
                        CssClass="text-danger small" ErrorMessage="Şifreler eşleşmiyor." />
                </div>
                <%-- Cloudflare Turnstile: toplu sahte hesap açmaya karşı (Security/Turnstile.cs) --%>
                <%= OnlineCompiler.Security.Turnstile.WidgetHtml %>
                <p class="form-text mb-3">Hesap oluşturarak <a runat="server" href="~/Kosullar">Kullanım Koşulları</a>'nı kabul etmiş ve <a runat="server" href="~/Gizlilik">Gizlilik ve Aydınlatma Metni</a>'ni okumuş olursunuz.</p>
                <asp:Button ID="RegisterButton" runat="server" Text="Hesap oluştur" CssClass="btn btn-primary w-100" OnClick="RegisterButton_Click" />
            </asp:Panel>

            <p class="auth-footer">Zaten hesabınız var mı? <a runat="server" href="~/Login">Giriş yapın</a></p>
        </div>
    </div>
</asp:Content>
