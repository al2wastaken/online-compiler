<%@ Page Title="Google ile hesap oluştur" Language="C#" MasterPageFile="~/Site.Master" AutoEventWireup="true" CodeBehind="GoogleKayit.aspx.cs" Inherits="OnlineCompiler.GoogleRegisterPage" %>

<asp:Content ID="BodyContent" ContentPlaceHolderID="MainContent" runat="server">
    <%-- Google ile ilk kez gelen (henüz bağlı hesabı olmayan) kullanıcı: kullanıcı adı ve şifre seçer, hesap bu Google
         hesabına bağlı olarak açılır. Şifre, hesap işlemleri (e-posta değiştirme, silme) ve Google'sız giriş için gereklidir. --%>
    <div class="auth-wrap">
        <div class="panel auth-card">
            <h1>Hesabınızı oluşturun</h1>
            <p class="subtitle">Google hesabınız (<strong><asp:Literal ID="GoogleEmailText" runat="server" Mode="Encode" /></strong>)
                doğrulandı; bu adres hesabınızın doğrulanmış e-posta adresi olarak kaydedilir. Bu sitede kullanacağınız
                kullanıcı adını ve bir şifre seçin; sonraki girişlerde ikisinden birini
                (Google veya kullanıcı adı + şifre) kullanabilirsiniz.</p>

            <asp:Panel ID="MessagePanel" runat="server" CssClass="alert alert-danger" Visible="false" EnableViewState="false">
                <asp:Literal ID="MessageText" runat="server" Mode="Encode" />
            </asp:Panel>

            <asp:Panel runat="server" DefaultButton="CreateButton">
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
                <%= OnlineCompiler.Security.Turnstile.WidgetHtml %>
                <p class="form-text mb-3">Hesap oluşturarak <a runat="server" href="~/Kosullar">Kullanım Koşulları</a>'nı kabul etmiş ve <a runat="server" href="~/Gizlilik">Gizlilik ve Aydınlatma Metni</a>'ni okumuş olursunuz.</p>
                <asp:Button ID="CreateButton" runat="server" Text="Hesap oluştur" CssClass="btn btn-primary w-100" OnClick="CreateButton_Click" />
            </asp:Panel>

            <p class="auth-footer">Zaten bir hesabınız var mı? Önce <a runat="server" href="~/Login">kullanıcı adı ve şifrenizle giriş yapın</a>,
                sonra Google hesabınızı <strong>Hesabım</strong> sayfasından bağlayın.</p>
        </div>
    </div>
</asp:Content>
