<%@ Page Title="Şifremi unuttum" Language="C#" MasterPageFile="~/Site.Master" AutoEventWireup="true" CodeBehind="SifremiUnuttum.aspx.cs" Inherits="OnlineCompiler.ForgotPasswordPage" %>

<asp:Content ID="BodyContent" ContentPlaceHolderID="MainContent" runat="server">
    <div class="auth-wrap">
        <div class="panel auth-card">
            <h1>Şifremi unuttum</h1>
            <p class="subtitle">Daha önce <strong>Hesabım</strong> sayfasında oluşturduğunuz kurtarma koduyla yeni şifre belirleyin.
                Kod tek kullanımlıktır; şifre değişince tüm oturumlarınız kapatılır.</p>

            <asp:Panel ID="MessagePanel" runat="server" CssClass="alert alert-danger" Visible="false" EnableViewState="false">
                <asp:Literal ID="MessageText" runat="server" Mode="Encode" />
            </asp:Panel>

            <asp:Panel runat="server" DefaultButton="ResetButton">
                <div class="mb-3">
                    <asp:Label runat="server" AssociatedControlID="UsernameBox" CssClass="form-label" Text="Kullanıcı adı" />
                    <asp:TextBox ID="UsernameBox" runat="server" CssClass="form-control" MaxLength="30" autocomplete="username" />
                    <asp:RequiredFieldValidator runat="server" ControlToValidate="UsernameBox" Display="Dynamic"
                        CssClass="text-danger small" ErrorMessage="Kullanıcı adı gerekli." />
                </div>
                <div class="mb-3">
                    <asp:Label runat="server" AssociatedControlID="CodeBox" CssClass="form-label" Text="Kurtarma kodu" />
                    <asp:TextBox ID="CodeBox" runat="server" CssClass="form-control font-monospace" MaxLength="40" autocomplete="off"
                        placeholder="XXXX-XXXX-XXXX-XXXX" spellcheck="false" />
                    <asp:RequiredFieldValidator runat="server" ControlToValidate="CodeBox" Display="Dynamic"
                        CssClass="text-danger small" ErrorMessage="Kurtarma kodu gerekli." />
                </div>
                <div class="mb-3">
                    <asp:Label runat="server" AssociatedControlID="PasswordBox" CssClass="form-label" Text="Yeni şifre" />
                    <asp:TextBox ID="PasswordBox" runat="server" TextMode="Password" CssClass="form-control" MaxLength="128" autocomplete="new-password" />
                    <asp:RegularExpressionValidator runat="server" ControlToValidate="PasswordBox" Display="Dynamic"
                        ValidationExpression="^[\s\S]{8,128}$" CssClass="text-danger small" ErrorMessage="Şifre 8-128 karakter olmalı." />
                    <asp:RequiredFieldValidator runat="server" ControlToValidate="PasswordBox" Display="Dynamic"
                        CssClass="text-danger small" ErrorMessage="Yeni şifre gerekli." />
                </div>
                <div class="mb-3">
                    <asp:Label runat="server" AssociatedControlID="ConfirmBox" CssClass="form-label" Text="Yeni şifre (tekrar)" />
                    <asp:TextBox ID="ConfirmBox" runat="server" TextMode="Password" CssClass="form-control" MaxLength="128" autocomplete="new-password" />
                    <asp:CompareValidator runat="server" ControlToValidate="ConfirmBox" ControlToCompare="PasswordBox" Display="Dynamic"
                        CssClass="text-danger small" ErrorMessage="Şifreler eşleşmiyor." />
                </div>
                <%= OnlineCompiler.Security.Turnstile.WidgetHtml %>
                <asp:Button ID="ResetButton" runat="server" Text="Şifreyi sıfırla" CssClass="btn btn-primary w-100" OnClick="ResetButton_Click" />
            </asp:Panel>

            <p class="auth-footer">Kurtarma kodunuz yoksa şifrenizi sıfırlamanın başka bir yolu yoktur (e-posta adresi saklamıyoruz).
                <a runat="server" href="~/Login">Girişe dön</a></p>
        </div>
    </div>
</asp:Content>
