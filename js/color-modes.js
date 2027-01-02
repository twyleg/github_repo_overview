// Apply the preference before first paint, even before the account menu is parsed.
(() => {
    const system = matchMedia("(prefers-color-scheme: dark)");
    let preference = "system";
    try {
        const saved = localStorage.getItem("theme");
        if (saved === "light" || saved === "dark") preference = saved;
    } catch { /* Storage is optional. */ }

    function apply() {
        document.documentElement.dataset.bsTheme = preference === "system"
            ? (system.matches ? "dark" : "light") : preference;
    }
    apply();
    system.addEventListener("change", apply);
    document.addEventListener("DOMContentLoaded", () => {
        for (const input of document.querySelectorAll('[name="appearance"]')) {
            input.checked = input.value === preference;
            input.onchange = () => {
                preference = input.value;
                apply();
                try { localStorage.setItem("theme", preference); } catch { /* Use for this page only. */ }
            };
        }
    });
})();
