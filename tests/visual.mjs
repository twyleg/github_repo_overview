// Run with the matching Bootstrap CSS and Playwright installed (see README).
import assert from "node:assert/strict";
import { chromium, firefox } from "playwright";
import { batch } from "./fixtures.js";
import { github, restRepo } from "./admin-fixtures.js";

const projects = [
    ["aperture", "api-gateway", "Request routing, rate limits and authentication for the public API", "PRIVATE", 4],
    ["aperture", "design-tokens", "Shared color, spacing and typography primitives", "PUBLIC", 38],
    ["atlas-labs", "cli", "Command-line tools for managing Atlas environments", "PUBLIC", 120],
    ["atlas-labs", "deployment-config", "Kubernetes manifests for staging and production", "INTERNAL", 255],
    ["cobalt", "event-stream", "A lightweight event processor for distributed services", "PRIVATE", 420],
    ["cobalt", "webhooks", null, "PRIVATE", 1500],
    ["fern-studio", "icons", "An open collection of SVG icons for the web", "PUBLIC", 3000],
    ["luna", "dotfiles", "Terminal, shell and editor configuration", "PUBLIC", 6200],
    ["luna", "notes", "Engineering notes and architecture decisions", "PRIVATE", 18000],
    ["northstar", "documentation", "Developer guides and API reference", "PUBLIC", 132000],
    ["northstar", "test-" + "x".repeat(90), "Very long description ".repeat(40), "INTERNAL", 155000],
];
const owners = [...new Set(projects.map(p => p[0]))];
const avatar = name => "https://avatars.githubusercontent.com/u/" + owners.indexOf(name);
const ago = minutes => new Date(Date.now() - minutes * 60000).toISOString();
const invitations = [0, 2, 4, 6].map((index, i) => {
    const [owner, name, description, visibility, age] = projects[index];
    const repo = restRepo(owner, name, index + 10);
    repo.owner.avatar_url = avatar(owner);
    return {
        id: i + 1, permissions: ["write", "read", "maintain", "admin"][i], created_at: ago(age * 5),
        inviter: { login: ["maya", "daniel", "nico", "sam"][i] },
        repository: { ...repo, description, visibility: visibility.toLowerCase() },
    };
});

function repositories(variables) {
    const { archived, cursor } = variables;
    const json = batch(variables, archived ? 8 : 5000, archived ? 5000 : 0);
    if (!cursor && !archived) {
        projects.forEach(([owner, name, description, visibility, age], i) => {
            Object.assign(json.data.viewer.repositories.nodes[i], {
                name, nameWithOwner: owner + "/" + name, description, visibility, pushedAt: ago(age),
                url: "https://github.com/" + owner + "/" + name, isFork: i === 2 || i === 7,
                owner: { login: owner, avatarUrl: avatar(owner) },
            });
        });
    }
    for (const repo of json.data.viewer.repositories.nodes) {
        if (repo.owner.login === "Example") {
            repo.nameWithOwner = "sandbox/" + repo.name;
            repo.owner.login = "sandbox";
            repo.owner.avatarUrl = "https://example.invalid/missing";
        }
    }
    return json;
}

function identicon(i) {
    const color = ["#5836ba", "#155db2", "#182543", "#18725e", "#81438d", "#ac491f"][i];
    const path = ["M7 25 16 6l9 19-9-6Z", "M6 22 13 9l8 13ZM18 10l7 12", "M23 11a9 9 0 1 0 0 10M16 16h9",
        "M10 24V9h13M10 16h10", "M20 6a10 10 0 1 0 6 15A11 11 0 0 1 20 6Z", "M8 24V8l16 16V8"][i];
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="${color}"/>
        <path d="${path}" fill="none" stroke="white" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

async function verify(browser) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, colorScheme: "light" });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const admin = github("luna");
    const auth = Promise.withResolvers();
    const decline = Promise.withResolvers();
    const firstPage = Promise.withResolvers();
    const protection = Promise.withResolvers();
    let fail = false;
    let denyInvitations = false;
    let pages = 0;
    let logins = 0;
    let empty = false;
    await page.route("**/*", async route => {
        const request = route.request();
        const { origin, pathname: path, search } = new URL(request.url());
        if (origin === "http://localhost") return route.fulfill({ path: "." + path });
        if (origin === "https://avatars.githubusercontent.com") {
            return route.fulfill({ contentType: "image/svg+xml", body: identicon(Number(path.split("/").pop())) });
        }
        const headers = { "Access-Control-Allow-Origin": "*" };
        if (path.endsWith("bootstrap.min.css")) return route.fulfill({ path: process.env.BOOTSTRAP_CSS ?? "node_modules/bootstrap/dist/css/bootstrap.min.css", headers });
        if (origin !== "https://api.github.com") return route.abort();
        if (path === "/user") {
            logins++;
            await auth.promise;
            return route.fulfill({ headers, json: { id: empty ? 43 : 42, login: "luna", avatar_url: avatar("luna") } });
        }
        if (empty && path === "/graphql") return route.fulfill({ headers, json: batch(request.postDataJSON().variables, 0) });
        if (empty) return route.fulfill({ headers, json: [] });
        if (path === "/user/repository_invitations/1") {
            await decline.promise;
            return route.fulfill({ status: 503, headers, json: {} });
        }
        if (path === "/user/orgs") return route.fulfill({ headers, json: owners.map((login, i) => ({
            id: i + 1, login, avatar_url: avatar(login),
        })) });
        if (path === "/user/repository_invitations") return route.fulfill({
            status: denyInvitations ? 403 : 200, headers, json: denyInvitations ? {} : invitations,
        });
        if (path === "/graphql" && request.postData().includes("GetRepositories")) {
            pages++;
            await firstPage.promise;
            return route.fulfill({ headers, status: fail ? 503 : 200, json: repositories(request.postDataJSON().variables) });
        }
        if (path.endsWith("/rulesets") && request.method() === "POST") await protection.promise;
        const [status, json] = admin.respond(path + search, request.method(), request.postDataJSON());
        return route.fulfill({ status, headers, json });
    });
    const checkLayout = async () => {
        const overflow = await page.evaluate(() => [...document.querySelectorAll("html, dialog[open], .modal-body, .account-panel, .entry, .invitation, .toolbar")]
            .filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.className || node.tagName));
        assert.deepEqual(overflow, [], JSON.stringify(page.viewportSize()) + " overflow " + overflow);
    };
    const sizes = [[360, 800], [412, 915], [768, 1024], [1024, 768], [1366, 768], [1920, 1080], [2560, 1440], [320, 640], [568, 320], [900, 600]];
    async function checkSizes() {
        for (const [width, height] of sizes) {
            await page.setViewportSize({ width, height });
            await checkLayout();
        }
        await page.setViewportSize({ width: 1366, height: 768 });
    }
    const shot = async name => {
        await checkLayout();
        if (process.env.SCREENSHOTS && browser.browserType() === chromium) {
            await page.screenshot({ path: process.env.SCREENSHOTS + "/" + name + ".png", animations: "disabled" });
        }
    };
    await page.goto("http://localhost/index.html");
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue("--bs-blue").trim()), "#0d6efd");
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue("--surface").trim()), "#fff");
    await checkSizes();
    await shot("login");
    await page.fill("#github-username", "luna");
    await page.fill("#github-token", "dummy-token");
    await page.press("#github-token", "Enter");
    await page.waitForSelector("#connect-button:disabled");
    await page.press("#github-token", "Enter");
    auth.resolve();
    await page.waitForSelector("#repos-load-status .skeleton");
    assert.equal(logins, 1);
    await shot("loading");
    firstPage.resolve();
    await page.waitForSelector("#repos-load-status:has-text('Up to date')");
    assert.equal(pages, 50);
    assert.equal(await page.locator("#repos-list a").count(), 100);
    assert.equal(await page.locator("#repos-list a").first().getAttribute("href"), "https://github.com/aperture/api-gateway");
    assert.match(await page.locator("#repos-list time").first().getAttribute("title"), /Last pushed/);
    await checkSizes();
    await page.waitForSelector("#invitation-count:text('4')");
    await page.locator("#repos-list a").first().hover();
    await page.mouse.move(0, 0);
    await shot("repositories");
    await page.click("#repos-load-status summary");
    await page.waitForSelector("#repos-load-status .dataset:has-text('GraphQL cost 50')");
    await shot("details");
    await page.setViewportSize({ width: 360, height: 800 });
    await checkLayout();
    assert.ok((await page.locator("#repos-load-status .sync-info").boundingBox()).width > 320);
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.keyboard.press("Escape");
    assert.equal(await page.isVisible("#repos-load-status .dataset"), false);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForSelector('html[data-bs-theme="dark"]');
    await shot("dark");
    await checkSizes();
    await page.click("#account summary");
    await shot("account");
    await checkSizes();
    await page.keyboard.press("Escape");
    await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize({ width: 412, height: 915 });
    await page.click("header .brand");
    await shot("mobile");
    await page.locator("#repos-list a").nth(99).scrollIntoViewIfNeeded();
    await page.waitForSelector("#repos-list a:nth-child(101)");
    assert.equal(await page.evaluate(() => document.querySelector("header").getBoundingClientRect().top), 0);
    await page.keyboard.press("/");
    await page.waitForSelector("#repos-filter-input-field:focus");
    await page.fill("#repos-filter-input-field", "repo-04999");
    await page.waitForSelector("#repos-load-status:has-text('1 of 5,000')");
    await shot("filtered");
    assert.equal(pages, 50);
    await page.fill("#repos-filter-input-field", "repo-05000");
    await page.waitForSelector("#repos-load-status .empty");
    await shot("empty");
    await page.check("#include-archived");
    await page.waitForSelector("#repos-list .archive");
    await shot("archived");
    await page.uncheck("#include-archived");
    await page.click("#repos-list-div .empty button");
    await page.waitForSelector("#repos-list a");
    fail = true;
    await page.click("#repos-reload-button");
    await page.waitForSelector("#repos-load-status .failure");
    assert.equal(await page.locator("#repos-list a").count(), 100);
    await shot("sync-error");
    fail = false;
    await page.click("#repos-reload-button");
    await page.waitForSelector("#repos-load-status:has-text('Up to date')");
    await page.click("#orgs-button");
    await page.waitForSelector("#orgs-list a");
    await shot("organizations");
    await page.click("#repos-button");
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.click("#create-repository");
    await page.fill("#creation-name", "workspace-tools");
    await shot("create-repository");
    await page.click("#creation-advanced summary");
    await checkSizes();
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => document.activeElement.id), "create-repository");
    await page.click("#invitations-button");
    await shot("invitations");
    await checkSizes();
    await page.locator(".decline").first().click();
    await page.waitForSelector(".actions .loading:has-text('Declining')");
    assert.equal(await page.locator('.actions [aria-disabled="true"]').count(), 2);
    decline.resolve();
    await page.waitForSelector(".invitation .error:has-text('503')");
    assert.equal(await page.locator('.actions [aria-disabled="true"]').count(), 0);
    denyInvitations = true;
    await page.click("#invitations-reload-button");
    await page.waitForSelector("#invitation-count:text('!')");
    await page.waitForSelector("#invitations-load-status:has-text('permissions')");
    denyInvitations = false;
    await page.click("#invitations-reload-button");
    await page.waitForSelector("#invitation-count:text('4')");

    admin.override = call => call.method === "POST" && call.url.endsWith("/rulesets") && [403, { message: "Upgrade your plan" }];
    await page.click("#create-repository");
    await page.fill("#creation-name", "sample");
    await page.press("#creation-name", "Enter");
    await page.waitForSelector(".steps .loading:has-text('Apply branch protection')");
    await shot("progress");
    await page.click("#creation-cancel");
    protection.resolve();
    await page.waitForSelector("#creation-notice");
    await page.click("#create-repository");
    await page.waitForSelector(".steps .error:has-text('plan restriction')");
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.setViewportSize({ width: 360, height: 800 });
    await shot("failure");
    await checkSizes();
    admin.override = null;
    await page.click("#creation-submit");
    await page.waitForSelector("#creation-result:has-text('created successfully')");
    assert.equal(admin.calls.filter(call => call.url.endsWith("/generate")).length, 1);
    await page.click("#creation-another");
    assert.equal(await page.inputValue("#creation-name"), "");
    await page.keyboard.press("Escape");
    await page.click("#account summary");
    await page.click("#disconnect");
    await page.setViewportSize({ width: 360, height: 800 });
    empty = true;
    await page.fill("#github-username", "luna");
    await page.fill("#github-token", "dummy-token");
    await page.press("#github-token", "Enter");
    await page.waitForSelector(".empty:has-text('No active repositories')");
    assert.equal(await page.evaluate(() => document.activeElement.id), "repos-button");
    await page.click("#repos-list-div .empty button");
    await page.waitForSelector(".empty:has-text('No accessible repositories')");
    await page.click("#orgs-button");
    await page.waitForSelector(".empty:has-text('No organizations')");
    await page.click("#invitations-button");
    await page.waitForSelector(".empty:has-text('No pending')");
    assert.equal(await page.isVisible("#invitation-count"), false);
    assert.deepEqual(errors, []);
    console.log(browser.browserType().name(), "visual checks passed");
}
for (const type of [chromium, firefox]) {
    const browser = await type.launch();
    try { await verify(browser); } finally { await browser.close(); }
}
