import { element, icon, timestamp } from "./ui.js";

function progressText({ progress, syncedAt }) {
    let text = syncedAt ? "Updating" : "Loading";
    if (progress) {
        const { loaded, total } = progress;
        text += total >= loaded ? ` · ${loaded} / ${total}` : ` · ${loaded} loaded`;
    }
    return text;
}

function statusLine(dataset) {
    const { name, syncedAt, error, progress, loading } = dataset;
    const parts = [name[0].toUpperCase() + name.slice(1)];
    if (syncedAt) parts.push("Last updated " + new Date(syncedAt).toLocaleString());
    if (loading) parts.push(syncedAt ? "Updating in background" : "Loading");
    else if (error) parts.push("Update failed");
    else if (syncedAt) parts.push(dataset.fresh ? "Up to date" : "Refresh due");
    if (progress?.cost) parts.push(`GraphQL cost ${progress.cost}`, `${progress.remaining} points remaining`);
    return element("div", "dataset", parts.join(" · "));
}

export function createStatus(status, refresh) {
    const count = element("strong", "");
    const details = element("details", "sync");
    const summary = element("summary", "");
    const info = element("div", "sync-info");
    details.append(summary, info);
    const errors = element("div", "failures");
    const state = element("div", "state");
    status.append(count, details, errors, state);

    return (datasets, label, total, breakdown = "") => {
        const loading = datasets.find(d => d.loading);
        const failed = datasets.filter(d => d.error);
        const synced = datasets.map(d => d.syncedAt).filter(Boolean);
        const unavailable = !total && (failed.length || (loading && !synced.length));
        count.textContent = unavailable ? status.closest("section").querySelector("h1").textContent : label;
        refresh.classList.toggle("loading", !!loading);
        refresh.title = refresh.querySelector("span").textContent = failed.length ? "Retry" : "Refresh";
        details.hidden = !loading && !synced.length && !failed.length;
        if (loading) summary.replaceChildren(icon("refresh"), progressText(loading));
        else if (failed.length) summary.replaceChildren(icon("error"), "Update failed");
        else if (synced.length) summary.replaceChildren(icon("success"), "Updated ", timestamp(Math.min(...synced), "Updated"));
        if (!details.hidden) summary.append(icon("down"));
        summary.className = loading ? "loading" : failed.length ? "error" : "updated";
        info.replaceChildren(breakdown, ...datasets.map(statusLine));
        errors.replaceChildren();
        for (const { name, error } of failed) {
            const message = element("div", "failure", (datasets.length > 1 ? name + " · " : "") + error);
            message.prepend(icon("warning"));
            errors.append(message);
        }
        state.replaceChildren();
        if (loading && !synced.length && !total) {
            const skeleton = element("div", "skeleton");
            skeleton.setAttribute("aria-hidden", "true");
            skeleton.append(...Array.from({ length: 4 }, () => element("div", "")));
            state.append(skeleton);
        }
        return state;
    };
}
