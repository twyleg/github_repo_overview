import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "../js/api/client.js";
import { repositories } from "../js/api/graphql.js";
import { authenticate, organizations } from "../js/api/rest.js";
import { collect } from "../js/view.js";
import { batch, node, page } from "./fixtures.js";

async function all(pages) {
    const items = new Map();
    for await (const part of pages) {
        for (const item of part.items) items.set(item.id, item);
    }
    return { items };
}

for (const [active, archived] of [
    [0, 0], [0, 100], [1, 0], [99, 1], [100, 100], [101, 99], [500, 0],
    [400, 600], [1000, 1000], [5000, 5000],
]) {
    test(`cursor pagination for ${active} active and ${archived} archived`, async () => {
        for (const include of [false, true]) {
            const count = include ? archived : active;
            let calls = 0;
            const data = await all(repositories(async (url, signal, { query, variables }) => {
                assert.equal(url, "/graphql");
                assert.match(query, /first: 100/);
                assert.match(query, /isArchived: \$archived/);
                assert.match(query, /ownerAffiliations: \[OWNER, COLLABORATOR, ORGANIZATION_MEMBER\]/);
                assert.doesNotMatch(query, /isFork:|visibility:|privacy:/);
                assert.equal(variables.archived, include);
                assert.equal(variables.cursor, calls ? String(calls * 100) : null);
                calls++;
                return { body: batch(variables, count, include ? active : 0) };
            }, include));
            assert.equal(calls, Math.max(1, Math.ceil(count / 100)));
            assert.equal(data.items.size, count);
        }
    });
}

test("combined GraphQL IDs match mocked REST coverage for different grants", async () => {
    const fixtures = [
        [1, "me", "PRIVATE", false], [2, "outside", "PUBLIC", true],
        [3, "team", "INTERNAL", false], [4, "org", "PRIVATE", true],
    ].map(([id, owner, visibility, archived]) => ({
        ...node(id, archived, owner), name: "same", nameWithOwner: owner + "/same", visibility, isFork: id === 4,
    }));
    for (const granted of [fixtures, fixtures.slice(0, 2), fixtures.slice(1, 2)]) {
        const rest = granted.map(repo => ({ node_id: repo.id }));
        const lists = [];
        for (const archived of [false, true]) {
            const nodes = granted.filter(repo => repo.isArchived === archived);
            if (nodes.length) nodes.push(nodes[0]);
            lists.push(await all(repositories(async () => ({ body: page(nodes, new Set(nodes).size) }), archived)));
        }
        const { matches } = collect(lists, "SaME");
        assert.deepEqual(matches.map(i => i.id).sort(), rest.map(i => i.node_id));
        assert.deepEqual(matches.map(i => i.fullName), granted.map(i => i.nameWithOwner).sort());
        if (granted === fixtures) assert.equal(matches.find(i => i.owner === "org").fork, true);
    }
});

test("shared session, safe REST Link pagination and GraphQL POST", async t => {
    const org = { id: 5, login: "test", avatar_url: "https://example.com/avatar", ignored: true };
    const next = "https://api.github.com/user/orgs?per_page=100&page=2";
    const responses = [
        Response.json({ id: 42 }),
        Response.json([org], { headers: { Link: `<${next}>; rel="next", <${next}>; rel="last"` } }),
        Response.json([]), Response.json(page([])),
    ];
    const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
        assert.equal(url.origin, "https://api.github.com");
        assert.equal(options.cache, "no-store");
        assert.equal(options.credentials, "omit");
        assert.equal(options.redirect, "error");
        assert.equal(options.headers.Authorization, "Bearer dummy");
        if (url.pathname === "/graphql") assert.equal(options.method, "POST");
        return responses.shift();
    });
    const request = createClient("dummy");
    assert.equal(await authenticate(request), 42);
    const orgs = await all(organizations(request));
    assert.deepEqual(orgs.items.get(5), { id: 5, login: "test", url: "https://github.com/orgs/test/repositories", avatarUrl: org.avatar_url });
    await all(repositories(request, false));
    assert.deepEqual(fetch.mock.calls.map(c => c.arguments[0].pathname), ["/user", "/user/orgs", "/user/orgs", "/graphql"]);
    await assert.rejects(request("https://example.org/"));
    assert.equal(fetch.mock.callCount(), 4);
});

test("reject unexpected origins, paths, credentials and repeated REST pages", async () => {
    for (const url of ["https://evil.org/user/orgs?page=2", "https://api.github.com/user?page=2",
        "https://evil@api.github.com/user/orgs?page=2", "https://api.github.com/user/orgs?page=1", "invalid"]) {
        let calls = 0;
        await assert.rejects(all(organizations(async () => {
            calls++;
            return { body: [], headers: new Headers({ Link: `<${url}>; rel="next"` }) };
        })));
        assert.equal(calls, 1);
    }
});

test("reject missing or cyclic cursors, null nodes, wrong dataset, unsafe links and truncation", async () => {
    const missing = page([node(1)], 2);
    missing.data.viewer.repositories.pageInfo.hasNextPage = true;
    for (const response of [missing, page([node(1)], 2, "repeat"), page([null]), page([node(1, true)]),
        page([{ ...node(1), url: "javascript:alert(1)" }]), page([], 10), {}, page([], 1, "x")]) {
        let calls = 0;
        await assert.rejects(all(repositories(async () => {
            if (++calls > 2) throw new Error("loop");
            return { body: response };
        }, false)), /incomplete/);
    }
});

test("reject HTTP and GraphQL errors even with usable partial data, without exposing raw messages", async t => {
    for (const [status, type, message] of [
        [200, "GRAPHQL_VALIDATION_FAILED", /rejected/], [200, "RESOURCE_LIMITS_EXCEEDED", /resource limit/],
        [200, "FORBIDDEN", /permissions/], [403, "", /permissions/], [401, "", /token/], [503, "", /503/],
    ]) {
        const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({
            ...page([node(1)]), errors: [{ type, message: "dummy" }],
        }, { status }));
        await assert.rejects(all(repositories(createClient("dummy"), false)), e =>
            message.test(e.message) && !e.message.includes("dummy"));
        fetch.mock.restore();
    }
});

test("primary and secondary limits suppress early retries", async t => {
    for (const response of [
        Response.json({ errors: [{ type: "RATE_LIMITED" }] }, { headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "2000000000" } }),
        Response.json({ message: "secondary rate limit" }, { status: 403, headers: { "Retry-After": "45" } }),
        Response.json({ message: "slow down" }, { status: 429 }),
    ]) {
        const fetch = t.mock.method(globalThis, "fetch", async () => response);
        const request = createClient("dummy");
        for (let i = 0; i < 2; i++) await assert.rejects(all(repositories(request, false)), /Retry after/);
        assert.equal(fetch.mock.callCount(), 1);
        fetch.mock.restore();
    }
});
