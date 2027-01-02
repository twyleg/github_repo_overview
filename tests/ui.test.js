import test from "node:test";
import assert from "node:assert/strict";
import { relativeTime } from "../js/ui.js";
import { createClient } from "../js/api/client.js";

test("relative time labels for push, sync and invitation times", () => {
    const now = Date.parse("2026-01-02T03:04:05Z");
    for (const [minutes, label] of [
        [-1, "just now"], [0, "just now"], [15, "15 min ago"], [60, "1 hour ago"], [180, "3 hours ago"],
        [1440, "yesterday"], [12 * 1440, "12 days ago"], [90 * 1440, "3 months ago"], [365 * 1440, "1 year ago"],
    ]) assert.equal(relativeTime(new Date(now - minutes * 60000).toISOString(), now), label);
});

test("a delayed operation cannot issue a request after disconnect", async t => {
    const session = new AbortController();
    const request = createClient("dummy", session.signal);
    const fetch = t.mock.method(globalThis, "fetch", assert.fail);
    session.abort();
    await assert.rejects(request("/user"), { name: "AbortError" });
    assert.equal(fetch.mock.callCount(), 0);
});
