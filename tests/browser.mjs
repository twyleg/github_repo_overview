// Optional integration checks. Run with `node tests/browser.mjs` after installing Playwright.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { firefox, chromium } from "playwright";
import { github, restRepo } from "./admin-fixtures.js";
import { batch } from "./fixtures.js";

for (const browser of [firefox, chromium]) {
    const profile = await mkdtemp("./browser-test-");
    let context;
    try {
        const errors = [];
        const calls = [];
        let release, blocked, failure;
        let account = 42;
        let status = 200;
        let page, admin;
        let pending = [];
        const actions = [];

        async function start() {
            context = await browser.launchPersistentContext(profile, { colorScheme: "dark" });
            page = context.pages()[0];
            page.setDefaultTimeout(5000);
            page.on("pageerror", e => errors.push(e.message));
            await page.route("**/*", async route => {
                const request = route.request();
                const url = new URL(request.url());
                const path = url.pathname;
                if (url.origin === "http://localhost") {
                    if (path === "/") return route.fulfill({ path: "index.html" });
                    if (/^\/(js|css)\/[a-z\-/.]+$/.test(path)) return route.fulfill({ path: "." + path });
                }
                if (url.origin !== "https://api.github.com") {
                    if (path.endsWith("bootstrap.min.css") && process.env.BOOTSTRAP_CSS) {
                        return route.fulfill({ path: process.env.BOOTSTRAP_CSS, headers: { "Access-Control-Allow-Origin": "*" } });
                    }
                    return route.fulfill({ body: "", contentType: "text/css" });
                }
                const headers = { "Access-Control-Allow-Origin": "*" };
                if (path === "/user") {
                    calls.push("auth");
                    return route.fulfill({ status, headers, json: { id: account, login: "tester" } });
                }
                if (path === "/user/repository_invitations") return route.fulfill({ headers, json: pending });
                if (path.startsWith("/user/repository_invitations/")) {
                    actions.push(request.method() + " " + path);
                    pending = pending.filter(item => !path.endsWith("/" + item.id));
                    return route.fulfill({ headers, status: 204 });
                }
                if (path === "/repos/Acme/shared") return route.fulfill({ headers, json: restRepo("Acme", "shared", 77) });
                if (admin && (path.startsWith("/repos/") || (path === "/graphql" && !request.postData().includes("GetRepositories")))) {
                    const [status, json] = admin.respond(path + url.search, request.method(), request.postDataJSON());
                    return route.fulfill({ headers, status, json });
                }
                if (path === "/user/orgs") {
                    calls.push("orgs");
                    return route.fulfill({ headers, json: [{ id: 1, login: "SecretOrg", avatar_url: "https://example.com/avatar" }] });
                }
                assert.equal(path, "/graphql");
                const { variables } = request.postDataJSON();
                const { archived, cursor } = variables;
                const name = archived ? "archived" : "active";
                calls.push(name);
                if (blocked === name && cursor) await new Promise(resolve => { release = resolve; });
                if (failure === "expired") return route.fulfill({ status: 401, headers, json: {} });
                const json = batch(variables, 101, archived ? 101 : 0);
                if (!cursor) json.data.viewer.repositories.nodes[0].description = "<img onerror=alert(1)>";
                if (failure === name && cursor) json.errors = [{ type: "RESOURCE_LIMITS_EXCEEDED" }];
                return route.fulfill({ headers, json });
            });
            await page.goto("http://localhost/");
        }

        async function login(token = "dummy-token") {
            await page.fill("#github-username", "different-from-account-id");
            await page.fill("#github-token", token);
            await page.press("#github-token", "Enter");
        }

        const ready = async (count = 1) => {
            await page.waitForFunction(count =>
                document.querySelectorAll("#repos-load-status div").length === count &&
                [...document.querySelectorAll("#repos-load-status div, #orgs-load-status div")]
                    .every(d => d.textContent.includes("Up to date")) &&
                document.querySelector("#orgs-load-status div"), count);
        };
        const check = () => page.check("#include-archived");
        const uncheck = () => page.uncheck("#include-archived");
        const releasePage = async () => {
            const deadline = Date.now() + 5000;
            while (!release) {
                assert.ok(Date.now() < deadline, "Second page was never requested");
                await new Promise(resolve => setTimeout(resolve, 10));
            }
            blocked = null;
            release();
            release = null;
        };
        const records = () => page.evaluate(async () => {
            const db = await new Promise(resolve => {
                const open = indexedDB.open("github-repo-overview");
                open.onsuccess = () => resolve(open.result);
            });
            const request = db.transaction("snapshots").objectStore("snapshots").getAll();
            db.close();
            return new Promise(resolve => {
                request.onsuccess = () => resolve(request.result.map(record => ({
                    keys: Object.keys(record).sort(), data: new TextDecoder().decode(record.data),
                })));
            });
        });

        await start();
        blocked = "active";
        await login();
        await page.waitForSelector("#repos-list a");
        assert.match(await page.textContent("#repos-load-status"), /100 \/ 101/);
        assert.equal(await page.locator("#repos-list p img").count(), 0);
        assert.equal(await page.isChecked("#include-archived"), false);
        assert.equal(await page.getAttribute("html", "data-bs-theme"), "dark");
        await page.fill("#repos-filter-input-field", "REPO-001");
        await page.waitForSelector("#repos-list a", { state: "detached" });
        await releasePage();
        await ready();
        assert.equal(await page.locator("#repos-list a").count(), 1);
        assert.deepEqual(calls.splice(0).sort(), ["active", "active", "auth", "orgs"]);

        blocked = "archived";
        await check();
        await page.waitForSelector("#repos-list .badge");
        await uncheck();
        assert.equal(await page.locator("#repos-list .badge").count(), 0);
        await check();
        await releasePage();
        await ready(2);
        await uncheck();
        await check();
        assert.equal(await page.inputValue("#repos-filter-input-field"), "REPO-001");
        assert.match(await page.textContent("#repos-load-status"), /100 of 202 repositories · 101 active · 101 archived/);
        assert.deepEqual(calls.splice(0), ["archived", "archived"]);
        const stored = await records();
        assert.equal(stored.length, 3);
        for (const record of stored) {
            assert.deepEqual(record.keys, ["data", "iv", "salt", "ticket", "version"]);
            assert.doesNotMatch(record.data, /dummy-token|SecretOrg|Private project|Example/);
        }
        await context.close();
        await start();
        status = 401;
        await login();
        await page.waitForSelector("#sign-in-status:text('rejected')");
        assert.equal(await page.locator("#repos-list a").count(), 0);
        status = 200;
        await login();
        await ready();
        assert.equal(await page.isChecked("#include-archived"), false);
        await check();
        await ready(2);
        assert.deepEqual(calls.splice(0), ["auth", "auth"]);

        failure = "archived";
        await page.click("#repos-reload-button");
        await page.waitForSelector("#repos-load-status:has-text('Update failed')");
        assert.match(await page.textContent("#repos-load-status"), /202 repositories/);
        assert.deepEqual(calls.splice(0).sort(), ["active", "active", "archived", "archived"]);
        failure = null;
        await page.reload();
        await login();
        await ready();
        await check();
        await ready(2);
        assert.deepEqual(calls.splice(0), ["auth"]);
        // Change just the active ciphertext and check that other fresh records survive.
        await page.evaluate(async () => {
            const db = await import("/js/cache/indexed-db.js");
            const { createCipher } = await import("/js/cache/encryption.js");
            const key = await (await createCipher(42, "dummy-token")).slot("active");
            const record = await db.read(key);
            new Uint8Array(record.data)[0] ^= 1;
            await db.replaceIfCurrent(key, record.ticket, record);
        });
        await page.reload();
        await login();
        await ready();
        await check();
        await ready(2);
        assert.deepEqual(calls.splice(0), ["auth", "active", "active"]);

        await page.reload();
        await page.evaluate(() => {
            const now = Date.now;
            Date.now = () => now() + 2 * 3600000;
        });
        blocked = "active";
        await login();
        await page.waitForSelector("#repos-load-status:has-text('Updating in background')");
        assert.match(await page.textContent("#repos-load-status"), /101 repositories/);
        await page.click("#repos-reload-button");
        await releasePage();
        await ready();
        assert.deepEqual(calls.splice(0), ["auth", "active", "active"]);
        failure = "expired";
        await page.click("#repos-reload-button");
        await page.waitForSelector("#sign-in-status:text('rejected')");
        assert.equal(await page.locator("#repos-list a, #orgs-list a").count(), 0);
        assert.deepEqual(calls.splice(0), ["active"]);
        failure = null;

        for (const [id, token] of [[42, "rotated"], [43, "dummy-token"]]) {
            account = id;
            await page.reload();
            await login(token);
            await ready();
            assert.deepEqual(calls.splice(0).sort(), ["active", "active", "auth", "orgs"]);
        }

        page.once("dialog", dialog => dialog.accept());
        await page.click("#clear-cache");
        await page.waitForSelector("#cache-status:text('Cache cleared')");
        assert.equal((await records()).length, 0);
        await page.click("#repos-reload-button");
        await ready();
        assert.deepEqual(calls.splice(0), ["active", "active"]);
        const writes = await page.evaluate(async () => {
            const db = await import("/js/cache/indexed-db.js");
            const first = await db.begin("test");
            const second = await db.begin("test");
            await db.commit("test", second, { value: 2 });
            await db.commit("test", first, { value: 1 });
            const saved = await db.read("test");
            const pending = await db.begin("test");
            await db.clearCache();
            await db.commit("test", pending, { value: 3 });
            return [saved.value, !!await db.read("test")];
        });
        assert.deepEqual(writes, [2, false]);
        await page.emulateMedia({ colorScheme: "light" });
        await page.waitForSelector('html[data-bs-theme="light"]');
        admin = github();
        const accepted = restRepo("Acme", "shared", 77);
        pending = [
            { id: 1, repository: accepted, permissions: "write", inviter: { login: "Alice" }, created_at: new Date().toISOString() },
            { id: 2, repository: restRepo("Bob", "archive", 78), permissions: "read" },
        ];
        await page.reload();
        await login();
        await ready();
        await page.waitForSelector("#invitation-count:text('2')");
        await page.fill("#repos-filter-input-field", "sampl");
        await page.click("#invitations-button");
        await page.waitForSelector("#invitations-list:has-text('private')");
        await page.fill("#invitations-filter-input-field", "aliCe");
        await page.waitForSelector("#invitations-load-status:text('1 of 2')");
        await page.click("#invitations-list button:text('Accept')");
        await page.waitForSelector("#invitation-count:text('1')");
        assert.equal(await page.inputValue("#invitations-filter-input-field"), "aliCe");
        assert.match(await page.textContent("#invitations-load-status"), /No invitations match/);
        await page.fill("#invitations-filter-input-field", "");
        await page.click("#invitations-list button:text('Decline')");
        await page.waitForSelector("#invitations-load-status:text('No pending')");
        assert.deepEqual(actions, ["PATCH /user/repository_invitations/1", "DELETE /user/repository_invitations/2"]);
        await page.click("#create-repository");
        assert.equal(await page.evaluate(() => document.activeElement.id), "creation-name");
        assert.equal(await page.inputValue("#creation-owner"), "tester");
        assert.equal(await page.inputValue("#creation-visibility"), "private");
        assert.equal(await page.inputValue("#creation-template"), "twyleg/template_project_blank");
        assert.equal(await page.isChecked("#creation-invite"), false);
        await page.keyboard.press("Escape");
        await page.waitForSelector("#creation-dialog", { state: "hidden" });
        await page.click("#create-repository");
        await page.fill("#creation-name", "sample");
        assert.equal(await page.textContent("#creation-preview"), "tester/sample");
        await page.press("#creation-name", "Enter");
        await page.waitForSelector("#creation-result:text('created successfully')");
        assert.equal(await page.getAttribute("#creation-open", "href"), "https://github.com/tester/sample");
        assert.equal(admin.calls.filter(call => call.url.endsWith("/generate")).length, 1);
        await page.click("#creation-cancel");
        await page.click("#repos-button");
        assert.equal(await page.inputValue("#repos-filter-input-field"), "sampl");
        await page.waitForSelector("#repos-list h6:text('tester/sample')");
        calls.length = 0;
        await page.reload();
        await login();
        await ready();
        assert.deepEqual(calls.splice(0), ["auth"]);
        for (const repo of ["Acme/shared", "tester/sample"]) {
            await page.fill("#repos-filter-input-field", repo);
            await page.waitForSelector("#repos-list h6:text('" + repo + "')");
        }
        assert.match(await page.textContent("#repos-load-status"), /103 repositories/);
        for (const record of await records()) assert.doesNotMatch(record.data, /tester|shared|Alice|sample|dummy-token/);
        pending = Array.from({ length: 20 }, (_, i) => ({
            id: i + 10, repository: restRepo("Example", "long-name-".repeat(9) + i, 300 + i),
            inviter: { login: "Alice", html_url: "javascript:alert(1)" },
        }));
        await page.setViewportSize({ width: 390, height: 780 });
        await page.click("#invitations-button");
        await page.click("#invitations-reload-button");
        await page.waitForSelector("#invitation-count:text('20')");
        assert.equal(await page.locator("#invitations-list a[href^='javascript:']").count(), 0);
        if (process.env.BOOTSTRAP_CSS) {
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        }
        const decline = page.locator("#invitations-list button:text('Decline')").nth(7);
        await decline.evaluate(button => button.scrollIntoView({ block: "center", behavior: "instant" }));
        const scroll = await page.evaluate(() => scrollY);
        await decline.click();
        await page.waitForSelector("#invitation-count:text('19')");
        assert.equal(await page.evaluate(() => scrollY), scroll);
        await page.setViewportSize({ width: 1280, height: 720 });
        pending = [];
        await page.addInitScript(() => {
            Object.defineProperty(window, "indexedDB", { value: undefined });
            Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });
        });
        await page.reload();
        await login();
        await ready();
        assert.match(await page.textContent("#cache-status"), /unavailable/);
        assert.deepEqual(calls.splice(0).sort(), ["active", "active", "auth", "orgs"]);
        assert.deepEqual(errors, []);
        console.log(browser.name(), "passed");
    } finally {
        await context?.close();
        await rm(profile, { recursive: true, force: true });
    }
}
