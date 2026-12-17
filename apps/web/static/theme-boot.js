// Tema, sayfa çizilmeden önce uygulanır (temalar arasında "yanıp sönme" olmasın). Seçim tarayıcıda ("oc-theme");
// giriş yapılmışsa hesaptaki tema uygulama açılınca okunup buraya da yazılır. "system": işletim sisteminin açık/koyu
// tercihine göre Site Açık veya Site Koyu. Tema listesi: src/lib/theme.svelte.ts.
(function () {
  var DARK = { 'site-dark': 1, 'vs-dark': 1, 'solarized-dark': 1, monokai: 1, dracula: 1, nord: 1, 'hc-black': 1 };
  var LIGHT = { 'site-light': 1, 'vs-light': 1, 'github-light': 1, 'solarized-light': 1 };
  var choice = null;
  try {
    choice = localStorage.getItem('oc-theme');
  } catch {
    /* gizli pencere: localStorage yok */
  }
  if (!DARK[choice] && !LIGHT[choice]) choice = 'system';
  var theme = choice;
  if (choice === 'system')
    theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'site-dark' : 'site-light';
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.setAttribute('data-mode', DARK[theme] ? 'dark' : 'light');
})();
