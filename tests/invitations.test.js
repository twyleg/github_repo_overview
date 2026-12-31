import test from "node:test";
import assert from "node:assert/strict";
import { createClient, GitHubError } from "../js/api/client.js";
import { Inbox, matchesInvitation } from "../js/invitations/invitation-service.js";

const endpoint = "/user/repository_invitations";
const invitation = {
    id: 8, created_at: "2026-03-10T00:00:00Z", inviter: { login: "Alice" },
    repository: { full_name: "Acme/Example", owner: { login: "Acme" }, name: "Example", description: "My project" },
};

test("paged Link, deduplication, sorting, local search, freshness and bodyless actions", async t => {
    const next = "https://api.github.com" + endpoint + "?page=2&per_page=100";
    const responses = [
        Response.json([{ id: 1 }, invitation], { headers: { Link: `<${next}>; rel="next"` } }),
        Response.json([invitation, { id: 3, created_at: "2026-05-01" }]),
        new Response(null, { status: 204 }), new Response(null, { status: 204 }),
    ];
    const calls = [];
    const added = [];
    t.mock.method(globalThis, "fetch", async (url, options) => {
        calls.push([options.method, url.pathname + url.search, options.body]);
        return responses.shift();
    });
    const inbox = new Inbox(createClient("dummy"), () => {}, repo => added.push(repo), assert.fail);
    await inbox.load();
    await inbox.load();
    assert.deepEqual(inbox.items.map(item => item.id), [3, 8, 1]);
    for (const query of ["EXAMPLE", "acme", "ACME/ex", "aliCe", "PROJECT"]) assert.ok(matchesInvitation(invitation, query));
    assert.equal(matchesInvitation({ id: 1 }, "foo"), false);
    await Promise.all([inbox.act(invitation, true), inbox.act(invitation, false)]);
    await inbox.act(inbox.items[0], false);
    assert.deepEqual(calls, [
        ["GET", endpoint + "?per_page=100&page=1", undefined],
        ["GET", endpoint + "?page=2&per_page=100", undefined],
        ["PATCH", endpoint + "/8", undefined], ["DELETE", endpoint + "/3", undefined],
    ]);
    assert.deepEqual(added, [invitation.repository]);
    assert.deepEqual(inbox.items, [{ id: 1 }]);
});

test("in-flight refresh cannot resurrect accepted invitation even when overview update fails", async () => {
    const wait = Promise.withResolvers();
    let calls = 0;
    const inbox = new Inbox(async (url, signal, options) => {
        calls++;
        if (!options) return wait.promise;
    }, () => {}, () => { throw new Error("dummy"); }, assert.fail);
    inbox.items = [invitation];
    const loading = inbox.load();
    await inbox.load(true);
    await inbox.act(invitation, true);
    wait.resolve({ body: [invitation], headers: new Headers() });
    await loading;
    await inbox.act(invitation, true);
    assert.deepEqual(inbox.items, []);
    assert.match(inbox.notice, /Accepted.*Refresh Repos/);
    assert.doesNotMatch(inbox.notice, /dummy/);
    assert.equal(calls, 2);
});

test("preserve data on permission/network failures, refresh after withdrawal", async () => {
    let withdrawn = false;
    const inbox = new Inbox(async (url, signal, options) => {
        if (options) throw new GitHubError("failed", "temporary", withdrawn ? 404 : 503);
        if (!withdrawn) throw new GitHubError("denied", "permission", 403);
        return { body: [], headers: new Headers() };
    }, () => {}, assert.fail, assert.fail);
    inbox.items = [invitation];
    await inbox.load(true);
    assert.match(inbox.error, /permissions/);
    await inbox.act(invitation, false);
    assert.equal(inbox.items.length, 1);
    assert.equal(inbox.busy.size, 0);
    assert.equal(inbox.errors.get(8), "failed");
    withdrawn = true;
    await inbox.act(invitation, false);
    assert.match(inbox.notice, /withdrawn/);
    assert.equal(inbox.items.length, 0);
});

test("REST writes expose status, empty 202, safe errors and independent permission failures", async t => {
    const queue = [
        new Response(null, { status: 202 }),
        Response.json({ message: "dummy" }, { status: 403 }),
        Response.json({ id: 1 }),
    ];
    t.mock.method(globalThis, "fetch", async () => queue.shift());
    const request = createClient("dummy");
    const result = await request("/repos/me/sample", undefined, { method: "POST", body: { value: 1 } });
    assert.equal(result.status, 202);
    assert.equal(result.body, null);
    await assert.rejects(request("/user/repository_invitations"), e =>
        e.status === 403 && e.kind === "permission" && !e.message.includes("dummy"));
    assert.deepEqual((await request("/user")).body, { id: 1 });
});
