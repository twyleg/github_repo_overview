import { filterDelay } from "../config.js";
import { avatarImage, element } from "../view.js";
import { Inbox, matchesInvitation } from "./invitation-service.js";

const byId = id => document.getElementById(id);
const permissions = { push: "Write", pull: "Read", admin: "Admin", maintain: "Maintain", triage: "Triage", write: "Write", read: "Read" };

function received(value) {
    const date = Date.parse(value);
    if (!Number.isFinite(date)) return "Date unavailable";
    const seconds = Math.max(0, (Date.now() - date) / 1000);
    const [unit, scale] = seconds >= 86400 ? ["day", 86400] : seconds >= 3600 ? ["hour", 3600] : ["minute", 60];
    const age = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(-Math.floor(seconds / scale), unit);
    return new Date(date).toLocaleDateString() + " · " + age;
}

function githubLink(label, path) {
    const link = element("a", "text-break", label);
    if (typeof path === "string" && path.split("/").every(part => /^[\w.-]+$/.test(part) && !/^\.+$/.test(part))) {
        link.href = "https://github.com/" + path;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
    }
    return link;
}

function row(item, inbox) {
    const { id, inviter, repository: repo } = item;
    const entry = element("div", "list-group-item py-3 d-flex flex-column flex-md-row gap-3 align-items-md-center");
    const details = element("div", "flex-grow-1 text-break");
    const title = element("div", "d-flex flex-wrap gap-2 align-items-center fw-semibold");
    const name = repo?.full_name ?? (repo?.owner?.login && repo.name ? repo.owner.login + "/" + repo.name : null);
    title.append(avatarImage(repo?.owner?.avatar_url), githubLink(name ?? repo?.name ?? "Repository unavailable", name));
    const visibility = repo?.visibility ?? (typeof repo?.private === "boolean" && (repo.private ? "private" : "public"));
    if (visibility) title.append(element("span", "badge text-bg-secondary text-capitalize", visibility));
    details.append(title);
    if (repo?.description) details.append(element("div", "mt-1 text-body-secondary", repo.description));
    const info = element("div", "mt-2 small d-flex flex-wrap gap-2 align-items-center");
    info.append("Invited by", avatarImage(inviter?.avatar_url, 20), githubLink(inviter?.login ?? "Unknown", inviter?.login),
        " · ", permissions[item.permissions] ?? item.permissions ?? "Access unknown", " · ", received(item.created_at));
    if (item.expired) info.append(" · Expired");
    else if (Number.isFinite(Date.parse(item.expires_at))) info.append(" · Expires " + new Date(item.expires_at).toLocaleString());
    details.append(info);
    if (inbox.errors.has(id)) details.append(element("div", "text-danger-emphasis", inbox.errors.get(id)));
    const buttons = element("div", "d-flex gap-3");
    for (const accept of [true, false]) {
        const action = element("button", accept ? "btn btn-success" : "btn btn-outline-danger", accept ? "Accept" : "Decline");
        action.disabled = inbox.busy.has(id);
        action.onclick = () => inbox.act(item, accept);
        buttons.append(action);
    }
    if (inbox.busy.has(id)) details.append(inbox.busy.get(id));
    entry.append(details, buttons);
    return entry;
}

export function invitationView(request, accepted, signOut, signal) {
    const inbox = new Inbox(request, render, accepted, signOut);
    const filter = byId("invitations-filter-input-field");
    const refresh = byId("invitations-reload-button");
    const count = byId("invitation-count");
    const status = byId("invitations-load-status");
    const list = byId("invitations-list");
    const notice = byId("invitation-notice");
    let timer;

    function render() {
        if (signal.aborted) return;
        const top = window.scrollY;
        const items = inbox.items.filter(item => !filter.value || matchesInvitation(item, filter.value));
        count.hidden = !inbox.error && !inbox.items.length;
        count.textContent = inbox.error ? "!" : inbox.items.length ? String(inbox.items.length) : "";
        count.title = inbox.error || "Pending invitations";
        refresh.disabled = !!inbox.loading;
        refresh.textContent = inbox.error ? "Retry" : "Refresh";
        notice.textContent = inbox.notice;
        const lines = [];
        if (inbox.loading) lines.push("Loading repository invitations…");
        if (inbox.error) lines.push(inbox.error);
        if (filter.value) lines.push(`${items.length} of ${inbox.items.length} invitations`);
        if (!items.length && !inbox.error && !inbox.loading) {
            lines.push(inbox.items.length ? "No invitations match your search." : "No pending repository invitations.");
        }
        status.textContent = lines.join(" · ");
        list.replaceChildren(...items.map(item => row(item, inbox)));
        if (!byId("invitations-list-div").hidden) window.scrollTo({ top, behavior: "instant" });
    }

    filter.oninput = () => {
        clearTimeout(timer);
        timer = setTimeout(render, filterDelay);
    };
    refresh.onclick = () => inbox.load(true);
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) inbox.load();
    }, { signal });
    signal.addEventListener("abort", () => {
        clearTimeout(timer);
        filter.oninput = refresh.onclick = null;
        filter.value = count.textContent = notice.textContent = status.textContent = "";
        list.replaceChildren();
    });
    return {
        load() {
            render();
            return inbox.load();
        },
    };
}
