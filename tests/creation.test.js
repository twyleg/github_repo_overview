import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "../js/api/client.js";
import { Creation } from "../js/creation/repository-creation.js";
import { repositoryCreationConfig as config } from "../js/config.js";
import { github, templatePath, user } from "./admin-fixtures.js";

function fixture(t, options = {}) {
    const mock = github(options.owner);
    const updates = [];
    const delays = [];
    t.mock.method(globalThis, "fetch", async (url, { method, body }) => {
        const [status, response] = mock.respond(url.pathname + url.search, method, body && JSON.parse(body));
        return Response.json(response, { status });
    });
    const job = new Creation({
        request: createClient("dummy"), user,
        options: {
            owner: user.login, name: "sample", description: "My project", visibility: config.defaultVisibility,
            template: config.defaultTemplate, settings: true, protection: true, invite: false, ...options,
        },
        delay: ms => delays.push(ms), changed() {}, signOut: assert.fail, update: repo => updates.push(repo),
    });
    const writes = () => mock.calls.filter(call => call.method !== "GET" &&
        (call.url !== "/graphql" || call.data.query.includes("mutation")));
    return { job, mock, updates, writes, delays };
}

test("private generation, bounded initialization, dynamic branch, settings, patterns and owned rulesets", async t => {
    const { job, mock, updates, writes, delays } = fixture(t);
    mock.missing = 2;
    await Promise.all([job.run(), job.run()]);
    assert.equal(job.outcome, "success", job.message);
    assert.deepEqual(delays, [500, 1000]);
    assert.equal(updates[0].node_id, mock.repo.node_id);
    assert.deepEqual(writes().map(call => call.url), [
        templatePath + "/generate", mock.path + "/branches/main/rename", mock.path, "/graphql", mock.path + "/rulesets",
    ]);
    const [create, rename, patch, rule, set] = writes();
    assert.deepEqual(create.data, { owner: "tester", name: "sample", description: "My project", private: true, include_all_branches: false });
    assert.deepEqual(rename.data, { new_name: "stable" });
    assert.deepEqual(patch.data, { has_issues: false, has_wiki: true, allow_squash_merge: true, merge_commit_title: "PR_TITLE" });
    const { input } = rule.data.variables;
    assert.equal(input.repositoryId, "R_admin_2");
    assert.equal(input.pattern, "release/*");
    assert.equal(input.requireLastPushApproval, true);
    assert.equal(input.requiresCodeOwnerReviews, true);
    assert.deepEqual(input.pushActorIds, ["U_1"]);
    assert.deepEqual(input.requiredStatusChecks, [{ context: "build", appId: "A_1" }]);
    assert.deepEqual(set.data.rules, [{ type: "deletion" }]);
    assert.deepEqual(set.data.bypass_actors, mock.ruleset.bypass_actors);
    assert.equal(set.data.id, undefined);
    assert.equal(set.data.source_type, undefined);
});

for (const [label, change] of [
    ["invalid name", ({ job }) => { job.options.name = "../bad"; }],
    ["name taken", ({ mock }) => { mock.exists = true; }],
    ["disabled template", ({ mock }) => { mock.source.is_template = false; }],
    ["unavailable branch", ({ mock }) => { mock.override = c => c.url.endsWith("/branches/stable") && [404, {}]; }],
    ["unresolved actor", ({ mock }) => { mock.rules[0].pushAllowances.nodes[0].actor = null; }],
    ["redacted bypass actors", ({ mock }) => { delete mock.ruleset.bypass_actors; }],
    ["missing collaborator", ({ mock }) => { mock.override = c => c.url.startsWith("/users/") && [404, {}]; }],
    ["organization denied", ({ mock }) => { mock.override = c => c.url === "/graphql" && [200, { data: { organization: { viewerCanCreateRepositories: false } } }]; }],
]) {
    test("stop before generation on " + label, async t => {
        const f = fixture(t, { owner: "acme", invite: true });
        change(f);
        await f.job.run();
        assert.equal(f.job.outcome, "failed");
        assert.deepEqual(f.writes(), []);
    });
}

test("private plan failure gates access, retry reconciles classic rules without regenerating", async t => {
    const { mock, job, writes } = fixture(t, { owner: "acme", invite: true });
    mock.override = c => c.method === "POST" && c.url.endsWith("/rulesets") && [403, { message: "Upgrade your plan" }];
    await job.run();
    assert.equal(job.outcome, "incomplete");
    assert.match(job.message, /plan restriction/);
    assert.equal(mock.pending.length, 0);
    mock.override = null;
    await job.run();
    assert.equal(job.outcome, "success", job.message);
    assert.equal(mock.applied.length, 1);
    assert.equal(mock.sets.length, 1);
    assert.equal(writes().filter(c => c.url.endsWith("/generate")).length, 1);
    assert.ok(writes().every(c => c.data?.private !== false && !c.data?.visibility));
    assert.deepEqual(writes().at(-1), { method: "PUT", url: mock.path + "/collaborators/twyleg-agent", data: { permission: "push" } });
});

test("verification detects changed protection before inviting, retry refuses replacement repository", async t => {
    const { mock, job, writes } = fixture(t, { invite: true });
    mock.override = () => { if (mock.applied.length) mock.applied[0].requiresCodeOwnerReviews = false; };
    await job.run();
    assert.equal(job.outcome, "incomplete");
    assert.match(job.message, /release\/\*/);
    assert.equal(mock.pending.length, 0);
    mock.repo.id++;
    const count = writes().length;
    await job.run();
    assert.match(job.message, /identity/);
    assert.equal(writes().length, count);
});

test("lost generation response cannot be retried or adopted by name", async t => {
    const { mock, job, writes } = fixture(t);
    mock.override = c => { if (c.url.endsWith("/generate")) throw new Error("dummy"); };
    await job.run();
    await job.run();
    assert.equal(job.outcome, "unknown");
    assert.doesNotMatch(job.message, /dummy/);
    assert.equal(writes().length, 1);
});

for (const kind of ["access", "pending", "retry", "new"]) {
    test("personal write invitation handles " + kind, async t => {
        const { job, mock, writes } = fixture(t, { invite: true });
        if (kind === "access") mock.access = "write";
        if (kind === "pending") mock.pending.push({ invitee: { login: "twyleg-agent" }, permissions: "write" });
        if (kind === "retry") mock.override = c => c.method === "PUT" && [403, {}];
        await job.run();
        if (kind === "retry") {
            assert.equal(job.steps.get("invite").status, "Failed");
            mock.override = null;
            await job.run();
        }
        assert.equal(job.outcome, "success", job.message);
        const puts = writes().filter(c => c.method === "PUT");
        assert.equal(puts.length, kind === "retry" ? 2 : kind === "new" ? 1 : 0);
        assert.ok(puts.every(c => c.data === undefined));
        assert.match(job.message, /access|pending|sent/);
        assert.equal(mock.applied.length, 1);
    });
}

test("missing administrative merge settings halt preflight even with readable metadata", async t => {
    const { mock, job, writes } = fixture(t);
    delete mock.source.allow_merge_commit;
    await job.run();
    assert.equal(job.outcome, "failed");
    assert.match(job.message, /settings are incomplete/);
    assert.deepEqual(writes(), []);
});

test("repository is listed even if initialization times out, retry starts at initialization", async t => {
    const { mock, job, updates, writes, delays } = fixture(t);
    mock.missing = 20;
    await job.run();
    assert.equal(job.outcome, "incomplete");
    assert.equal(job.steps.get("ready").status, "Failed");
    assert.equal(updates.length, 1);
    assert.equal(delays.length, 6);
    mock.missing = 0;
    await job.run();
    assert.equal(job.outcome, "success", job.message);
    assert.equal(writes().filter(c => c.url.endsWith("/generate")).length, 1);
});

test("explicit public choice, optional copies disabled, branch and files still verified", async t => {
    const { job, mock, writes } = fixture(t, { visibility: "public", settings: false, protection: false });
    mock.repo.visibility = "public";
    mock.repo.private = false;
    await job.run();
    assert.equal(job.outcome, "success", job.message);
    assert.equal(writes()[0].data.private, false);
    assert.equal(mock.repo.default_branch, "stable");
    assert.equal(writes().length, 2);
    assert.equal(mock.calls.some(c => c.url.includes("rulesets") || c.url === "/graphql"), false);
});

test("verification rejects a changed template file and gates collaborator access", async t => {
    const { job, mock } = fixture(t, { invite: true });
    mock.override = c => c.url.startsWith(mock.path + "/git/trees/") &&
        [200, { tree: [{ type: "blob", path: ".github/CODEOWNERS", sha: "different" }] }];
    await job.run();
    assert.equal(job.outcome, "incomplete");
    assert.match(job.message, /CODEOWNERS/);
    assert.equal(mock.pending.length, 0);
});

test("verification retry after 201 never sends a second invitation", async t => {
    const { job, mock, writes } = fixture(t, { invite: true });
    mock.override = c => mock.pending.length && c.url.includes("/invitations?") && [503, {}];
    await job.run();
    assert.equal(job.outcome, "incomplete");
    mock.override = null;
    await job.run();
    assert.equal(job.outcome, "success");
    assert.equal(writes().filter(c => c.method === "PUT").length, 1);
});

test("an unavailable optional setting and an overview failure are explicit warnings", async t => {
    const { job, mock } = fixture(t);
    delete mock.source.allow_auto_merge;
    job.update = () => { throw new Error("dummy"); };
    await job.run();
    assert.equal(job.outcome, "warning");
    assert.match(job.message, /allow_auto_merge/);
    assert.match(job.message, /Refresh Repos/);
    assert.doesNotMatch(job.message, /dummy/);
});

test("classic actor allowances follow their own cursors and preserve every ID", async t => {
    const { job, mock, writes } = fixture(t);
    const pushes = mock.rules[0].pushAllowances;
    pushes.totalCount = 2;
    pushes.pageInfo = { hasNextPage: true, endCursor: "next" };
    mock.override = c => c.data?.query?.includes("MoreActors") && [200, {
        data: { node: { pushAllowances: {
            totalCount: 2, pageInfo: { hasNextPage: false },
            nodes: [{ actor: { id: "A_2", __typename: "App" } }],
        } } },
    }];
    await job.run();
    assert.equal(job.outcome, "success", job.message);
    const create = writes().find(c => c.url === "/graphql");
    assert.deepEqual(create.data.variables.input.pushActorIds, ["U_1", "A_2"]);
});
