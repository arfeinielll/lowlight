// The theme of the site. It is chosen before the page is drawn, so that another theme does not flash first.
// The colours and letters are in themes.css, the smoke is in smoke.js.
{
  const FIRST = "beam", NAMES = ["plain", "clouds", "silk", "beam", "ash", "glow"];
  let theme = FIRST, able; // able: the browser draws with the video card
  try { theme = localStorage.getItem("theme"); } catch { /* storage is closed: the first theme every time */ }
  // Without hardware acceleration the processor would draw the smoke, slowly or badly, so then only the usual theme is left.
  const check = () => {
    if (able === undefined) {
      const gl = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
      able = !!gl;
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    }
    return able;
  };
  const apply = (name) => {
    theme = NAMES.includes(name) ? name : FIRST;
    const shown = theme !== "plain" && check() ? theme : "plain"; // the choice itself is kept for when acceleration is back
    document.documentElement.dataset.theme = shown;
    document.getElementById("themeStyle").media = shown === "plain" ? "not all" : "all";
    if (document.readyState === "loading") return;
    if (!smoke(shown === "plain" ? null : shown)) { able = false; return apply(theme); }
    document.documentElement.classList.toggle("weak", !check());
    document.querySelectorAll("[data-set]").forEach((b) => {
      b.setAttribute("aria-pressed", b.dataset.set === shown);
      b.disabled = !able && b.dataset.set !== "plain";
    });
  };
  apply(theme);
  addEventListener("DOMContentLoaded", () => {
    apply(theme);
    document.getElementById("themes").addEventListener("click", (e) => {
      const b = e.target.closest("[data-set]");
      if (!b) return;
      apply(b.dataset.set);
      try { localStorage.setItem("theme", theme); } catch { /* works until the page is closed */ }
    });
  });
  // Another tab of the site has changed the theme.
  addEventListener("storage", (e) => { if (e.key === "theme") apply(e.newValue); });
}

// The page says "Открываю базу" from the start. If a script breaks before the site is on screen, that line would stay forever.
{
  const broken = (e) => {
    if (e.type === "error" && e.target !== window && e.target.tagName !== "SCRIPT") return; // a picture that did not load
    if (!document.getElementById("layout")?.hidden || document.getElementById("gateLoad").hidden) return;
    document.getElementById("gateStatus").textContent = "Сайт не запустился. Обнови страницу. Если не поможет, попробуй через десять минут.";
  };
  addEventListener("error", broken, true);
  addEventListener("unhandledrejection", broken);
}
