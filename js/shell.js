import { avatarImage, byId, relativeTime } from "./ui.js";

const views = { repos: "Repositories", orgs: "Organizations", invitations: "Invitations" };
const account = byId("account");

for (const [name, title] of Object.entries(views)) {
    const section = byId("view").content.firstElementChild.cloneNode(true);
    section.id = name + "-list-div";
    section.querySelector("h1").textContent = title;
    const input = section.querySelector("input");
    input.id = name + "-filter-input-field";
    const label = "Search " + title.toLowerCase();
    input.setAttribute("aria-label", label);
    input.placeholder = label + "…";
    const refresh = section.querySelector(".refresh");
    refresh.id = name + "-reload-button";
    if (name === "repos") refresh.before(byId("archive-option").content);
    section.querySelector(".load-status").id = name + "-load-status";
    section.querySelector(".list-group").id = name + "-list";
    const more = section.querySelector(".more");
    more.id = name + "-more";
    more.textContent = "Show more " + title.toLowerCase();
    byId("overview").append(section);
}

export function selectView(name) {
    for (const view of Object.keys(views)) {
        byId(view + "-list-div").hidden = name !== view;
        const tab = byId(view + "-button");
        if (name === view) tab.setAttribute("aria-current", "page");
        else tab.removeAttribute("aria-current");
    }
    window.scrollTo({ top: 0, behavior: "instant" });
}

export function closeAccount() {
    account.open = false;
    account.querySelector("summary").focus();
}

export function openShell(user, signal) {
    byId("overview-nav").hidden = byId("overview").hidden = false;
    byId("account-avatar").append(avatarImage(user.avatar_url, user.login));
    byId("account-name").textContent = user.login;
    byId("profile").href = "https://github.com/" + encodeURIComponent(user.login);
    selectView("repos");
    if (matchMedia("(pointer: fine) and (min-width: 768px)").matches) byId("repos-filter-input-field").focus();
    else byId("repos-button").focus();

    const outside = event => {
        if (!account.contains(event.target)) account.open = false;
    };
    document.addEventListener("click", outside, { signal });
    document.addEventListener("focusin", outside, { signal });
    document.addEventListener("keydown", event => {
        if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey || document.querySelector("dialog[open]")) return;
        const search = document.querySelector("section:not([hidden]) input[type=search]");
        const target = event.target;
        const modifier = event.ctrlKey || event.metaKey;
        if (event.key === "Escape" && !modifier && account.open) {
            event.preventDefault();
            closeAccount();
            return;
        }
        if (account.open || target.isContentEditable || (target !== search && target.matches("input,textarea,select"))) return;
        if ((!modifier && event.key === "/") || (modifier && event.key.toLowerCase() === "k")) {
            if (target === search && !modifier) return; // Allow owner/repo queries.
            event.preventDefault();
            search.focus();
            search.select();
        } else if (event.key === "Escape" && !modifier) {
            const details = target.closest("details[open]");
            if (details) {
                details.open = false;
                details.querySelector("summary").focus();
            } else if (search.value) {
                event.preventDefault();
                search.parentElement.querySelector(".clear").click();
            }
        }
    }, { signal });

    const timer = setInterval(() => {
        for (const time of document.querySelectorAll("time")) {
            const updated = relativeTime(time.dateTime);
            if (time.textContent !== updated) time.textContent = updated;
        }
    }, 60000);
    signal.addEventListener("abort", () => {
        clearInterval(timer);
        account.open = false;
        byId("cache-dialog").close();
        byId("overview-nav").hidden = byId("overview").hidden = true;
        byId("account-avatar").replaceChildren();
        byId("account-name").textContent = "";
        byId("profile").removeAttribute("href");
        byId("notifications").replaceChildren();
        selectView(null);
    });
}
