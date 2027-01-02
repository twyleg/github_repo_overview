import { avatarImage, bindSearch, byId, element, emptyState, icon, identifier, timestamp, visibility } from "./ui.js";
import { createStatus } from "./status.js";

const batch = 100;
const alphabet = new Intl.Collator("en", { sensitivity: "base" });
const title = item => item.fullName ?? item.login;

export function collect(datasets, filter) {
    const included = new Map();
    for (const dataset of datasets) {
        if (dataset.denied) continue;
        for (const item of dataset.items.values()) {
            // Complete snapshots have already been reconciled. Prefer them during initial paging.
            if (dataset.syncedAt || !included.has(item.id)) included.set(item.id, item);
        }
    }

    const query = filter.toLowerCase();
    const matches = [];
    let archived = 0;
    for (const item of included.values()) {
        if (item.archived) archived++;
        if (title(item).toLowerCase().includes(query)) matches.push(item);
    }
    matches.sort((a, b) => alphabet.compare(title(a), title(b)));
    return { matches, archived, count: included.size };
}

function row(item) {
    const link = element("a", "entry");
    if (item.url.startsWith("https://github.com/")) link.href = item.url;
    const details = element("div", "description");
    const heading = element("h2", "entry-title");
    heading.append(identifier(title(item)));
    for (const [show, symbol, label] of [[item.archived, "archive", "Archived"], [item.fork, "fork", "Fork"]]) {
        if (!show) continue;
        const tag = element("span", "tag " + symbol, label);
        tag.prepend(icon(symbol));
        heading.append(tag);
    }
    details.append(heading);
    if (item.description) {
        const text = element("p", "", item.description);
        text.title = item.description;
        details.append(text);
    }
    link.append(avatarImage(item.avatarUrl, item.owner ?? item.login), details);
    if (item.visibility) link.append(visibility(item.visibility));
    if (item.pushedAt) link.append(timestamp(item.pushedAt, "Last pushed"));
    link.append(icon("external"));
    return link;
}

function sameRow(a, b) {
    return a === b || (a && title(a) === title(b) && a.url === b.url && a.avatarUrl === b.avatarUrl
        && a.pushedAt === b.pushedAt && a.description === b.description && a.archived === b.archived
        && a.fork === b.fork && a.visibility === b.visibility);
}

export function createView(name, sources) {
    const list = byId(name + "-list");
    const filter = byId(name + "-filter-input-field");
    const more = byId(name + "-more");
    const status = byId(name + "-load-status");
    const rows = new Map();
    let limit = batch;
    let result;
    let previous = [];
    let query;
    const refresh = byId(name + "-reload-button");
    const showStatus = createStatus(status, refresh);

    // Keep the search space complete but only mount rows as the user approaches them.
    function showRows() {
        const visible = result.matches.slice(0, limit);
        const wanted = new Map(visible.map(item => [item.id, item]));
        for (const [id, entry] of rows) {
            if (!sameRow(wanted.get(id), entry.item)) {
                entry.link.remove();
                rows.delete(id);
            }
        }
        let next = list.firstChild;
        for (const item of visible) {
            if (!rows.has(item.id)) rows.set(item.id, { item, link: row(item) });
            const { link } = rows.get(item.id);
            if (link !== next) list.insertBefore(link, next);
            next = link.nextSibling;
        }
        more.hidden = limit >= result.matches.length;
    }

    function render() {
        const datasets = sources();
        const changed = datasets.length !== previous.length || datasets.some((dataset, i) =>
            dataset.items !== previous[i].items || dataset.items.size !== previous[i].size
            || dataset.denied !== previous[i].denied);
        if (changed || query !== filter.value) {
            previous = datasets.map(({ items, denied }) => ({ items, denied, size: items.size }));
            if (query !== filter.value) limit = batch;
            query = filter.value;
            result = collect(datasets, query);
            showRows();
        }
        const { matches, archived, count } = result;
        const total = count.toLocaleString("en");
        const noun = name === "orgs" ? "organization" : "repository";
        const plural = name === "orgs" ? "organizations" : "repositories";
        const label = (query ? matches.length.toLocaleString("en") + " of " : "")
            + total + " " + (count === 1 ? noun : plural);
        const breakdown = name === "repos" ? (count - archived) + " active · "
            + (datasets.length > 1 ? archived + " archived" : "Archived repositories excluded") : "";
        const state = showStatus(datasets, label, count, breakdown);
        if (matches.length || datasets.some(d => d.loading || d.error)) return;
        if (query) {
            const excluded = name === "repos" && datasets.length === 1 ? " Archived repositories are excluded." : "";
            state.append(emptyState("No matching " + plural + "." + excluded, "Clear search",
                () => filter.parentElement.querySelector(".clear").click()));
        } else if (name === "orgs") {
            state.append(emptyState("No organizations available.", "Refresh", () => load(true)));
        } else if (datasets.length === 1) {
            state.append(emptyState("No active repositories. Archived repositories are excluded.",
                "Include archived", () => byId("include-archived").click()));
        } else {
            state.append(emptyState("No accessible repositories.", "Create repository", () => byId("create-repository").click()));
        }
    }

    more.onclick = () => {
        limit += batch;
        showRows();
    };
    const observer = new IntersectionObserver(entries => {
        if (entries[0].isIntersecting && !more.hidden) more.click();
    }, { rootMargin: "600px" });
    observer.observe(more);

    const unbind = bindSearch(name, render);
    function load(force = false) {
        for (const dataset of sources()) {
            if (force || !dataset.error) dataset.load(force);
        }
    }
    refresh.onclick = () => load(true);

    function dispose() {
        unbind();
        observer.disconnect();
        more.onclick = refresh.onclick = null;
        rows.clear();
        result = previous = null;
        list.replaceChildren();
        status.replaceChildren();
        more.hidden = true;
    }

    return { render, load, dispose };
}
