/* Sets the theme before the first paint. Load it as a blocking classic script
   in <head>. A module runs after the page has painted, and the light theme
   arrives as a flash of the dark one.

   The storage keys, the three modes, the Clear style and the two chrome colours must stay
   identical to the ones in ui/js/theme.js. A parity test asserts it. */
(function () {
  try {
    const stored = localStorage.getItem('sy-theme');
    const mode = ['system', 'light', 'dark'].indexOf(stored) < 0 ? 'system' : stored;
    const theme =
      mode === 'system' ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : mode;
    document.documentElement.setAttribute('data-theme', theme);
    if (localStorage.getItem('sy-style') === 'clear') document.documentElement.setAttribute('data-clear', '');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta)
      meta.setAttribute('content', theme === 'light' ? meta.getAttribute('data-light') || '#FFFFFF' : '#0d1117');
  } catch {}
  /* Keep two try blocks. Blocked storage throws and would skip the system setting. */
  let reduce = false;
  try {
    reduce = localStorage.getItem('sy-transparency') === 'reduce';
  } catch {}
  try {
    reduce = reduce || window.matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)').matches;
  } catch {}
  if (reduce) document.documentElement.setAttribute('data-transparency', 'reduce');
  try {
    const glass = JSON.parse(localStorage.getItem('sy-glass') || 'null');
    const vars = glass && glass[document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'];
    if (vars && !reduce)
      for (const k in vars)
        if (/^--(glass|folder|clear)-/.test(k)) document.documentElement.style.setProperty(k, vars[k]);
  } catch {}
})();
