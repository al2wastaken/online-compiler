<%@ Page Language="C#" EnableViewState="false" %>
<%-- Beklenmeyen hata (500). Kendi başına çalışır: ana şablonu ve veritabanını kullanmaz.
     Hatanın ayrıntısı kullanıcıya gösterilmez; Global.asax günlüğe (App_Data\Logs) yazar. --%>
<script runat="server">
    protected void Page_Load(object sender, EventArgs e)
    {
        Response.StatusCode = 500;
        Response.TrySkipIisCustomErrors = true;
    }
</script>
<!DOCTYPE html>
<html lang="tr">
<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light dark" />
    <title>Bir hata oluştu · Online Compiler</title>
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <style>
        :root { --bg: #e4e3df; --surface: #f5f4f1; --ink: #26251e; --muted: #5a5850; --action: #2456d6; --line: #d3d1c9; }
        @media (prefers-color-scheme: dark) { :root { --bg: #161512; --surface: #1f1e1a; --ink: #e6e4df; --muted: #a3a198; --action: #2f62de; --line: #34322c; } }
        * { box-sizing: border-box; }
        body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; background: var(--bg); color: var(--ink);
               font: 16px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; }
        .card { max-width: 440px; width: 100%; background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 32px; }
        .logo { width: 40px; height: 40px; }
        h1 { font-size: 22px; margin: 16px 0 8px; }
        p { color: var(--muted); margin: 0 0 24px; }
        a.btn { display: inline-block; background: var(--action); color: #fff; text-decoration: none; padding: 10px 18px; border-radius: 8px; font-weight: 500; }
        .code { font: 600 13px ui-monospace, Consolas, monospace; color: var(--muted); }
    </style>
</head>
<body>
    <main class="card">
        <svg class="logo" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#2456d6" /><g fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="8.5,10 14.5,16 8.5,22" /><line x1="17.5" y1="22" x2="24" y2="22" /></g></svg>
        <div class="code">500</div>
        <h1>Bir şeyler ters gitti</h1>
        <p>İsteğiniz işlenirken beklenmeyen bir hata oluştu. Sayfanın süresi dolmuş olabilir; sayfayı yenileyip tekrar deneyin.
           Sorun sürerse biraz sonra tekrar deneyin.</p>
        <a class="btn" href="/">Editöre dön</a>
    </main>
</body>
</html>
