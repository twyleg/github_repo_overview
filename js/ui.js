import { filterDelay } from "./config.js";

export const byId = id => document.getElementById(id);

export function element(tag, classes, text = "") {
    const node = document.createElement(tag);
    node.className = classes;
    node.textContent = text;
    return node;
}

export function icon(name) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    const use = document.createElementNS(ns, "use");
    use.setAttribute("href", "css/icons.svg#" + name);
    svg.classList.add("icon");
    svg.setAttribute("aria-hidden", "true");
    svg.append(use);
    return svg;
}

export function avatarImage(url, label) {
    const container = element("span", "avatar");
    container.setAttribute("aria-hidden", "true");
    const fallback = () => { container.textContent = label?.[0]?.toUpperCase() || "?"; };
    if (/^https:\/\/(avatars(?:[0-9]+)?\.githubusercontent\.com|github\.com)\//.test(url)) {
        const avatar = element("img", "");
        avatar.alt = "";
        avatar.loading = "lazy";
        avatar.onerror = fallback;
        avatar.src = url;
        container.append(avatar);
    } else fallback();
    return container;
}

export function visibility(value) {
    const label = value.toLowerCase();
    const tag = element("span", "visibility-tag", label);
    tag.prepend(icon(label === "internal" ? "org" : label === "private" ? "private" : "public"));
    return tag;
}

export function identifier(fullName) {
    const title = element("span", "identifier");
    const slash = fullName.indexOf("/");
    if (slash !== -1) title.append(element("span", "owner", fullName.slice(0, slash)), element("span", "separator", "/"));
    title.append(fullName.slice(slash + 1));
    return title;
}

export function relativeTime(value, now = Date.now()) {
    const minutes = Math.floor((now - new Date(value).getTime()) / 60000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return minutes + " min ago";
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return hours + (hours === 1 ? " hour ago" : " hours ago");
    const days = Math.floor(hours / 24);
    if (days === 1) return "yesterday";
    if (days < 30) return days + " days ago";
    const [n, unit] = days < 365 ? [Math.min(11, Math.floor(days / 30)), "month"] : [Math.floor(days / 365), "year"];
    return n + " " + unit + (n === 1 ? "" : "s") + " ago";
}

export function timestamp(value, label) {
    const date = new Date(value);
    const time = element("time", "", relativeTime(date));
    time.dateTime = date.toISOString();
    time.title = label + " " + date.toLocaleString();
    time.setAttribute("aria-label", time.title);
    return time;
}

export function emptyState(message, action, handle) {
    const state = element("div", "empty");
    state.append(icon("search"), element("span", "", message));
    if (action) {
        const button = element("button", "btn", action);
        button.onclick = handle;
        state.append(button);
    }
    return state;
}

export function bindSearch(name, render) {
    const input = byId(name + "-filter-input-field");
    const clear = input.parentElement.querySelector(".clear");
    const shortcut = input.nextElementSibling;
    let timer;
    function update() {
        clear.hidden = !input.value;
        shortcut.hidden = !!input.value;
        clearTimeout(timer);
    }
    input.oninput = () => {
        update();
        timer = setTimeout(render, filterDelay);
    };
    clear.onclick = () => {
        input.value = "";
        update();
        render();
        input.focus();
    };
    return () => {
        input.value = "";
        update();
        clear.onclick = input.oninput = null;
    };
}

export function notify(message, type = "success", id) {
    if (id) byId(id)?.remove();
    const notice = element("div", "notice " + type);
    if (id) notice.id = id;
    const dismiss = element("button", "clear");
    dismiss.setAttribute("aria-label", "Dismiss notification");
    dismiss.append(icon("close"));
    dismiss.onclick = () => notice.remove();
    notice.append(icon(type), element("span", "", message), dismiss);
    byId("notifications").append(notice);
    if (type === "success") setTimeout(() => notice.remove(), 5000);
}
