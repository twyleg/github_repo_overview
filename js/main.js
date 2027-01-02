// Copyright (C) 2024 twyleg

import { createClient, GitHubError } from "./api/client.js";
import { currentUser, organizations } from "./api/rest.js";
import { repositories } from "./api/graphql.js";
import { createCache } from "./cache/cache-manager.js";
import { Dataset, reconcile } from "./synchronization.js";
import { createView } from "./view.js";
import { overviewItem, repoPath } from "./api/repositories.js";
import { invitationView } from "./invitations/invitation-view.js";
import { creationDialog } from "./creation/creation-dialog.js";
import { byId, notify } from "./ui.js";
import { openShell, selectView, closeAccount } from "./shell.js";

// Expire the legacy host-only cookie without reading it.
try {
    document.cookie = "token=; Max-Age=0; Path=/";
} catch {
    // Browsers that block site storage may also block cookie deletion.
}

const form = byId("sign-in-form");
const tokenField = byId("github-token");
const button = byId("connect-button");
const status = byId("sign-in-status");
const login = byId("login");
const includeArchived = byId("include-archived");
const clear = byId("clear-cache");
const confirmation = byId("cache-dialog");

function showOverview(request, user, token, session) {
    let closed = false;
    function notice(message, type = "error") {
        if (!closed) notify(message, type, "cache-status");
    }
    const cache = createCache(user.id, token, () => notice("Local cache unavailable. Changes may not persist."));
    const active = new Dataset("active", cache, signal => repositories(request, false, signal), updateRepos, signOut);
    const archived = new Dataset("archived", cache, signal => repositories(request, true, signal), updateRepos, signOut);
    const orgs = new Dataset("organizations", cache, signal => organizations(request, signal), () => orgView.render(), signOut);
    const all = [active, archived, orgs];
    const repoView = createView("repos", () => includeArchived.checked ? [active, archived] : [active]);
    const orgView = createView("orgs", () => [orgs]);

    async function addRepository(repo) {
        if (closed) return;
        const item = overviewItem(repo);
        await (item.archived ? archived : active).add(item);
    }

    async function accepted(repo) {
        const [owner, name] = repo?.full_name?.split("/") ?? [repo?.owner?.login, repo?.name];
        const { body } = await request(repoPath(owner, name));
        await addRepository(body);
    }

    const inbox = invitationView(request, accepted, signOut, session.signal);
    creationDialog(request, user, orgs, addRepository, signOut, session.signal);

    function updateRepos() {
        reconcile(active, archived);
        repoView.render();
    }

    function signOut(message) {
        if (closed) return;
        closed = true;
        session.abort();
        for (const dataset of all) {
            dataset.cancel();
            dataset.items.clear();
            dataset.additions.clear();
        }
        byId("repos-button").onclick = byId("orgs-button").onclick = byId("invitations-button").onclick = null;
        repoView.dispose();
        orgView.dispose();
        clear.onclick = confirmation.onclose = includeArchived.onchange = null;
        includeArchived.checked = clear.disabled = false;
        byId("disconnect").onclick = null;
        tokenField.value = form.elements.username.value = "";
        login.hidden = false;
        status.textContent = message;
        login.append(form);
        form.elements.username.focus();
    }

    for (const [name, view] of [["repos", repoView], ["orgs", orgView], ["invitations", inbox]]) {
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

    byId("disconnect").onclick = () => signOut("");
    clear.onclick = () => {
        closeAccount();
        confirmation.returnValue = "";
        confirmation.showModal();
    };
    confirmation.onclose = async () => {
        if (confirmation.returnValue !== "clear" || closed) return;
        clear.disabled = true;
        for (const dataset of all) dataset.cancel();
        repoView.render();
        orgView.render();
        try {
            await cache.clear();
            notice("Cache cleared. Current lists remain in memory. Refresh each view to save fresh data.", "success");
        } catch {
            notice("Could not clear the local cache. Check your browser’s storage settings.");
        } finally {
            if (!closed) clear.disabled = false;
        }
    };

    openShell(user, session.signal);
    repoView.load();
    orgView.load();
    inbox.load();
}

form.addEventListener("submit", async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = "Connecting to GitHub…";
    const token = tokenField.value.trim();
    const session = new AbortController();
    const request = createClient(token, session.signal);
    let user;
    try {
        user = await currentUser(request);
    } catch (error) {
        status.textContent = error instanceof GitHubError ? error.message
            : "Could not reach GitHub. Check your connection and try again.";
        return;
    } finally {
        button.disabled = false;
    }
    tokenField.value = "";
    form.remove();
    login.hidden = true;
    showOverview(request, user, token, session);
});
