// Copyright (C) 2024 twyleg

import { createClient, GitHubError } from "./api/client.js";
import { authenticate, organizations } from "./api/rest.js";
import { repositories } from "./api/graphql.js";
import { createCache } from "./cache/cache-manager.js";
import { Dataset, reconcile } from "./synchronization.js";
import { createView } from "./view.js";

// Expire the legacy host-only cookie without reading it.
try {
    document.cookie = "token=; Max-Age=0; Path=/";
} catch {
    // Browsers that block site storage may also block cookie deletion.
}

const byId = id => document.getElementById(id);
const form = byId("sign-in-form");
const tokenField = byId("github-token");
const button = byId("connect-button");
const status = byId("sign-in-status");
const nav = byId("overview-nav");
const includeArchived = byId("include-archived");
const clear = byId("clear-cache");
const cacheStatus = byId("cache-status");

function selectView(name) {
    for (const view of ["repos", "orgs"]) {
        byId(view + "-list-div").hidden = name !== view;
        const tab = byId(view + "-button");
        tab.classList.toggle("active", name === view);
        tab.setAttribute("aria-current", name === view ? "page" : "false");
    }
}

function showOverview(request, account, token) {
    let closed = false;
    function notice(message) {
        if (closed) return;
        cacheStatus.textContent = message;
        cacheStatus.hidden = false;
    }
    const cache = createCache(account, token, () => notice("Local cache unavailable. Changes may not persist."));
    const active = new Dataset("active", cache, signal => repositories(request, false, signal), updateRepos, signOut);
    const archived = new Dataset("archived", cache, signal => repositories(request, true, signal), updateRepos, signOut);
    const orgs = new Dataset("organizations", cache, signal => organizations(request, signal), () => orgView.render(), signOut);
    const all = [active, archived, orgs];
    const repoView = createView("repos", () => includeArchived.checked ? [active, archived] : [active]);
    const orgView = createView("orgs", () => [orgs]);

    function updateRepos() {
        reconcile(active, archived);
        repoView.render();
    }

    function signOut(message) {
        closed = true;
        for (const dataset of all) dataset.cancel();
        byId("repos-button").onclick = byId("orgs-button").onclick = null;
        repoView.dispose();
        orgView.dispose();
        clear.onclick = includeArchived.onchange = null;
        nav.hidden = cacheStatus.hidden = true;
        selectView(null);
        status.textContent = message;
        document.body.append(form);
        tokenField.focus();
    }

    for (const [name, view] of [["repos", repoView], ["orgs", orgView]]) {
        byId(name + "-button").onclick = event => {
            event.preventDefault();
            selectView(name);
            view.load();
        };
    }

    includeArchived.checked = false;
    includeArchived.onchange = () => {
        if (includeArchived.checked) archived.load();
        else archived.pause();
        repoView.render();
    };

    clear.onclick = async () => {
        if (!confirm("Remove cached repositories and organizations for ALL accounts and tokens in this browser? Your login and saved passwords will be kept.")) return;
        clear.disabled = true;
        for (const dataset of all) dataset.cancel();
        repoView.render();
        orgView.render();
        try {
            await cache.clear();
            notice("Cache cleared. Current lists remain in memory. Refresh each view to save fresh data.");
        } catch {
            notice("Could not clear the local cache. Check your browser’s storage settings.");
        } finally {
            clear.disabled = false;
        }
    };

    nav.hidden = false;
    selectView("repos");
    byId("repos-button").focus();
    repoView.load();
    orgView.load();
}

form.addEventListener("submit", async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = "Connecting to GitHub…";
    const token = tokenField.value.trim();
    const request = createClient(token);
    let account;
    try {
        account = await authenticate(request);
    } catch (error) {
        status.textContent = error instanceof GitHubError ? error.message
            : "Could not reach GitHub. Check your connection and try again.";
        return;
    } finally {
        button.disabled = false;
    }
    tokenField.value = "";
    form.remove();
    showOverview(request, account, token);
});
