// Sets the light or dark theme before the app loads, so the page never flashes the wrong colours.
// Plain JS on purpose (runs before the bundle). Mirrors packages/ui/src/lib/theme.ts: keep in sync.
/* global localStorage, window, document */
(function () {
  try {
    var p = localStorage.getItem("hc-theme");
    // Light unless the person chose dark, or chose to follow a device that is in dark mode
    var dark = p === "dark" || (p === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    if (dark) {
      document.documentElement.classList.add("dark");
      var m = document.querySelector('meta[name="theme-color"]');
      if (m) m.setAttribute("content", "#0D161F");
    }
  } catch {
    /* storage blocked: light theme */
  }
})();
