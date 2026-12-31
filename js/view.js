import { filterDelay } from "./config.js";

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

export function element(tag, classes, text = "") {
    const node = document.createElement(tag);
    node.className = classes;
    node.textContent = text;
    return node;
}

export function avatarImage(url, size = 32) {
    const avatar = element("img", "rounded-circle flex-shrink-0");
    avatar.alt = "";
    avatar.width = avatar.height = size;
    avatar.loading = "lazy";
    avatar.onerror = () => { avatar.style.visibility = "hidden"; };
    if (/^https:\/\/(avatars(?:[0-9]+)?\.githubusercontent\.com|github\.com)\//.test(url)) avatar.src = url;
    else avatar.hidden = true;
    return avatar;
}

function row(item) {
    const link = element("a", "list-group-item list-group-item-action d-flex gap-3 py-3");
    if (item.url.startsWith("https://github.com/")) link.href = item.url;
    const avatar = avatarImage(item.avatarUrl);

    const details = element("div", "flex-grow-1 text-break");
    const heading = element("h6", "mb-0", title(item));
    if (item.archived) heading.append(element("span", "badge text-bg-secondary ms-2", "Archived"));
    details.append(heading);
    if (item.description) details.append(element("p", "mb-0 text-body-secondary", item.description));
    link.append(avatar, details);
    if (item.pushedAt) {
        const days = Math.floor((Date.now() - Date.parse(item.pushedAt)) / 86400000);
        link.append(element("small", "text-body-secondary text-nowrap", days + "d"));
    }
    return link;
}

function sameRow(a, b) {
    return a === b || (a && title(a) === title(b) && a.url === b.url && a.avatarUrl === b.avatarUrl
        && a.pushedAt === b.pushedAt && a.description === b.description && a.archived === b.archived);
}

function statusLine(dataset) {
    const { name, syncedAt, error, progress, loading } = dataset;
    const parts = [name[0].toUpperCase() + name.slice(1)];
    if (syncedAt) parts.push("Last updated " + new Date(syncedAt).toLocaleString());
    if (loading) {
        parts.push(syncedAt ? "Updating in background" : "Loading");
        if (progress) {
            const { loaded, total } = progress;
            parts.push(total > 0 && loaded <= total
                ? `${loaded} / ${total} (${Math.floor(100 * loaded / total)}%)` : loaded + " loaded");
        }
    } else if (error) {
        parts.push(syncedAt ? "Update failed" : "Incomplete", error, "Refresh to retry.");
    } else if (syncedAt) {
        parts.push(dataset.fresh ? "Up to date" : "Refresh due");
    }
    const line = element("div", error ? "text-danger-emphasis" : "", parts.join(" · "));
    if (progress?.cost) line.title = `GraphQL cost ${progress.cost} · ${progress.remaining} points remaining`;
    return line;
}

export function createView(name, sources) {
    const list = document.getElementById(name + "-list");
    const filter = document.getElementById(name + "-filter-input-field");
    const more = document.getElementById(name + "-more");
    const status = document.getElementById(name + "-load-status");
    const rows = new Map();
    let limit = batch;
    let result;
    let previous = [];
    let query;
    let timer;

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
        const filtered = query ? `${matches.length} of ` : "";
        const counts = name === "orgs" ? `${count} organizations`
            : `${count} repositories · ${count - archived} active`
                + (datasets.length > 1 ? ` · ${archived} archived` : "");
        status.replaceChildren(element("strong", "text-body", filtered + counts), ...datasets.map(statusLine));
    }

    more.onclick = () => {
        limit += batch;
        showRows();
    };
    const observer = new IntersectionObserver(entries => {
        if (entries[0].isIntersecting && !more.hidden) more.click();
    }, { rootMargin: "600px" });
    observer.observe(more);

    filter.oninput = () => {
        clearTimeout(timer);
        timer = setTimeout(render, filterDelay);
    };
    function load(force = false) {
        for (const dataset of sources()) {
            if (force || !dataset.error) dataset.load(force);
        }
    }
    const refresh = document.getElementById(name + "-reload-button");
    refresh.onclick = () => load(true);

    function dispose() {
        clearTimeout(timer);
        observer.disconnect();
        filter.value = "";
        filter.oninput = more.onclick = refresh.onclick = null;
        list.replaceChildren();
        status.replaceChildren();
        more.hidden = true;
    }

    return { render, load, dispose };
}
