/*
 * Runs synchronously in <head> before first paint (CSP: script-src 'self', so it
 * has to be an external file). Resolves the colour theme from the saved choice
 * (localStorage "riskope-theme": "system" | "light" | "dark") and the OS setting,
 * and keeps following the OS while the choice is "system".
 */
(function () {
  var KEY = 'riskope-theme';
  var root = document.documentElement;
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function pref() {
    try {
      var v = localStorage.getItem(KEY);
      return v === 'light' || v === 'dark' ? v : 'system';
    } catch (e) {
      return 'system';
    }
  }
  function apply() {
    var p = pref();
    var t = p === 'system' ? (media && media.matches ? 'dark' : 'light') : p;
    root.setAttribute('data-theme', t);
    root.setAttribute('data-theme-pref', p);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#13100e' : '#f3eee5');
  }
  apply();
  if (media) {
    var onChange = function () {
      if (pref() === 'system') {
        apply();
        window.dispatchEvent(new Event('riskope-theme'));
      }
    };
    if (media.addEventListener) media.addEventListener('change', onChange);
    else if (media.addListener) media.addListener(onChange);
  }
  window.__riskopeApplyTheme = apply;
})();
