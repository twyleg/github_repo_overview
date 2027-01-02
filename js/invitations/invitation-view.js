import { avatarImage, bindSearch, byId, element, emptyState, icon, identifier, notify, timestamp, visibility } from "../ui.js";
import { createStatus } from "../status.js";
import { Inbox, matchesInvitation } from "./invitation-service.js";

const permissions = { push: "Write", pull: "Read", admin: "Admin", maintain: "Maintain", triage: "Triage", write: "Write", read: "Read" };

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
    const entry = element("article", "invitation");
    const details = element("div", "description");
    const title = element("h2", "entry-title");
    const name = repo?.full_name ?? (repo?.owner?.login && repo.name ? repo.owner.login + "/" + repo.name : null);
    const link = githubLink("", name);
    link.append(identifier(name ?? repo?.name ?? "Repository unavailable"));
    title.append(link);
    const access = repo?.visibility ?? (typeof repo?.private === "boolean" && (repo.private ? "private" : "public"));
    if (access) title.append(visibility(access));
    details.append(title);
    if (repo?.description) {
        const description = element("p", "", repo.description);
        description.title = repo.description;
        details.append(description);
    }
    const info = element("div", "invitation-info");
    const by = element("span", "", "Invited by ");
    by.append(githubLink(inviter?.login ?? "Unknown", inviter?.login));
    const level = permissions[item.permissions] ?? item.permissions;
    info.append(by, element("span", "", level ? level + " access" : "Access unknown"),
        Number.isFinite(Date.parse(item.created_at)) ? timestamp(item.created_at, "Invited") : element("span", "", "Date unavailable"));
    if (item.expired) info.append(element("span", "error", "Expired"));
    else if (Number.isFinite(Date.parse(item.expires_at))) info.append(element("span", "", "Expires " + new Date(item.expires_at).toLocaleString()));
    details.append(info);
    const error = element("div", "error");
    error.role = "alert";
    details.append(error);
    const buttons = element("div", "actions");
    buttons.setAttribute("role", "group");
    buttons.setAttribute("aria-label", name ?? "Invitation");
    const actions = [
        { key: "accept", label: "Accept", pending: "Accepting…", symbol: "check" },
        { key: "decline", label: "Decline", pending: "Declining…", symbol: "close" },
    ];
    buttons.setAttribute("aria-live", "polite");
    for (const { key, symbol, label } of actions) {
        const accept = key === "accept";
        const action = element("button", accept ? "btn btn-primary" : "btn decline");
        action.append(icon(symbol), element("span", "", label));
        action.onclick = () => inbox.act(item, accept);
        buttons.append(action);
    }
    entry.append(avatarImage(repo?.owner?.avatar_url, repo?.owner?.login), details, buttons);
    let previousBusy, previousError;
    return {
        entry,
        update() {
            const busy = inbox.busy.get(id);
            const message = inbox.errors.get(id);
            if (previousBusy === busy && previousError === message) return;
            previousBusy = busy;
            previousError = message;
            for (const [i, button] of [...buttons.children].entries()) {
                const { key, symbol, pending, label } = actions[i];
                const active = busy === key;
                button.setAttribute("aria-disabled", String(!!busy));
                button.classList.toggle("loading", active);
                button.firstChild.replaceWith(icon(active ? "refresh" : symbol));
                button.lastChild.textContent = active ? pending : label;
            }
            error.textContent = message ?? "";
        },
    };
}

export function invitationView(request, accepted, signOut, signal) {
    const inbox = new Inbox(request, render, accepted, signOut);
    const filter = byId("invitations-filter-input-field");
    const refresh = byId("invitations-reload-button");
    const count = byId("invitation-count");
    const status = byId("invitations-load-status");
    const showStatus = createStatus(status, refresh);
    const list = byId("invitations-list");
    const rows = new Map();

    function render() {
        if (signal.aborted) return;
        const top = window.scrollY;
        const items = inbox.items.filter(item => !filter.value || matchesInvitation(item, filter.value));
        const total = inbox.items.length;
        count.hidden = !inbox.error && !total;
        count.textContent = inbox.error ? "!" : total ? String(total) : "";
        count.title = inbox.error || "Pending invitations";
        count.classList.toggle("unknown", !!inbox.error);
        refresh.disabled = !!inbox.loading;
        if (inbox.notice) {
            notify(inbox.notice, inbox.noticeType);
            inbox.notice = "";
        }
        const label = inbox.error ? "Invitations" : (filter.value ? items.length + " of " : "") + total + (total === 1 ? " invitation" : " invitations");
        const { syncedAt, error, loading, fresh } = inbox;
        const state = showStatus([{ name: "invitations", syncedAt, error, loading, fresh }], label, total);
        if (!items.length && !inbox.error && !inbox.loading) {
            state.append(total
                ? emptyState("No invitations match your search.", "Clear search", () => filter.parentElement.querySelector(".clear").click())
                : emptyState("No pending repository invitations."));
        }
        const wanted = new Set(items);
        for (const [item, row] of rows) {
            if (wanted.has(item)) continue;
            if (row.entry.contains(document.activeElement)) filter.focus({ preventScroll: true });
            row.entry.remove();
            rows.delete(item);
        }
        let next = list.firstChild;
        for (const item of items) {
            if (!rows.has(item)) rows.set(item, row(item, inbox));
            const current = rows.get(item);
            current.update();
            if (current.entry !== next) list.insertBefore(current.entry, next);
            next = current.entry.nextSibling;
        }
        if (!byId("invitations-list-div").hidden) window.scrollTo({ top, behavior: "instant" });
    }

    const unbind = bindSearch("invitations", render);
    refresh.onclick = () => inbox.load(true);
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) inbox.load();
    }, { signal });
    signal.addEventListener("abort", () => {
        unbind();
        refresh.onclick = null;
        count.hidden = true;
        count.title = count.textContent = status.textContent = "";
        list.replaceChildren();
        rows.clear();
        inbox.items = [];
    });
    return { load: () => inbox.load() };
}
