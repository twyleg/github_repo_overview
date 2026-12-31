import test from "node:test";
import assert from "node:assert/strict";
import { createCipher } from "../js/cache/encryption.js";
import { datasets } from "../js/config.js";
import { Dataset, reconcile } from "../js/synchronization.js";
import { GitHubError } from "../js/api/client.js";
import { collect } from "../js/view.js";

test("encrypted snapshots are bound to account, credential, dataset and schema", async () => {
    const cipher = await createCipher(42, "dummy");
    const snapshot = { items: [{ id: "private-name" }], syncedAt: Date.now(), count: 1 };
    const first = await cipher.encrypt("active", 1, snapshot);
    const second = await cipher.encrypt("active", 1, snapshot);
    assert.deepEqual(await cipher.decrypt("active", 1, first), snapshot);
    assert.doesNotMatch(new TextDecoder().decode(first.data), /private-name|dummy/);
    assert.notDeepEqual(first.iv, second.iv);
    assert.notDeepEqual(first.salt, second.salt);
    for (const other of [await createCipher(42, "different"), await createCipher(43, "dummy")]) {
        assert.notDeepEqual(await other.slot("active"), await cipher.slot("active"));
        await assert.rejects(other.decrypt("active", 1, first));
    }
    await assert.rejects(cipher.decrypt("archived", 1, first));
    await assert.rejects(cipher.decrypt("active", 2, { ...first, version: 2 }));
    new Uint8Array(first.data)[0] ^= 1;
    await assert.rejects(cipher.decrypt("active", 1, first));
});

function fixture(pages, snapshot, name = "active") {
    const store = {
        saved: [], repaired: [],
        forDataset() { return this; },
        async read() { return snapshot; },
        async begin() { return "ticket"; },
        async save(items) { this.saved.push(items); },
        async repair(items) { this.repaired.push(items); },
    };
    return new Dataset(name, store, pages, () => {}, () => assert.fail("unexpected sign-out"));
}

const old = { id: "a", fullName: "one/before" };
const renamed = { id: "a", fullName: "two/after" };
const added = { id: "b", fullName: "one/new" };
const snapshot = { items: [old], syncedAt: Date.now() };

test("fresh empty cache, independent expiry and manual refresh", async () => {
    for (const name of Object.keys(datasets)) {
        const data = fixture(async function* () { yield { items: [] }; }, { ...snapshot, items: [] }, name);
        await data.load();
        assert.equal(data.cache.saved.length, 0);
        await data.load(true);
        assert.deepEqual(data.cache.saved, [[]]);
        data.syncedAt -= 2 * 3600000;
        assert.equal(data.fresh, name !== "active");
        data.syncedAt -= 24 * 3600000;
        await data.load();
        assert.deepEqual(data.cache.saved, [[], []]);
    }
});

test("stale snapshot remains searchable until complete, duplicate refresh suppressed", async () => {
    const wait = Promise.withResolvers();
    const started = Promise.withResolvers();
    const data = fixture(async function* () {
        yield { items: [renamed], total: 2 };
        started.resolve();
        await wait.promise;
        yield { items: [added], total: 2 };
    }, { items: [old, { id: "deleted", fullName: "one/gone" }], syncedAt: 1 });
    const loading = data.load();
    await started.promise;
    await data.load(true);
    assert.equal(data.progress.loaded, 1);
    assert.deepEqual(collect([data], "BEFORE").matches, [old]);
    assert.deepEqual(data.cache.saved, []);
    wait.resolve();
    await loading;
    assert.deepEqual(data.cache.saved, [[renamed, added]]);
    assert.deepEqual(collect([data], "").matches, [added, renamed]);
});

test("interrupted paging never saves partial results or overwrites complete data", async () => {
    for (const previous of [undefined, snapshot]) {
        const data = fixture(async function* () {
            yield { items: [added], total: 2 };
            assert.deepEqual([...data.items.values()], previous ? [old] : [added]);
            throw new GitHubError("temporary failure");
        }, previous);
        await data.load(true);
        assert.equal(data.error, "temporary failure");
        assert.equal(data.syncedAt, previous?.syncedAt ?? null);
        assert.deepEqual(data.cache.saved, []);
    }
});

test("cancellation prevents late results from superseding a newer refresh", async () => {
    const wait = Promise.withResolvers();
    const started = Promise.withResolvers();
    const data = fixture(async function* () {
        started.resolve();
        await wait.promise;
        yield { items: [old] };
    });
    const first = data.load();
    await started.promise;
    data.cancel();
    data.pages = async function* () { yield { items: [renamed] }; };
    await data.load(true);
    wait.resolve();
    await first;
    assert.deepEqual(data.cache.saved, [[renamed]]);
    assert.deepEqual([...data.items.values()], [renamed]);
});

test("newer archive or restore wins, independent of cache load order", async () => {
    for (const archivedWins of [true, false]) {
        const active = fixture(null, { items: [old], syncedAt: Date.now() - (archivedWins ? 100 : 0) });
        const archived = fixture(null, {
            items: [{ ...renamed, archived: true }], syncedAt: Date.now() - (archivedWins ? 0 : 100),
        }, "archived");
        await archived.load();
        await active.load();
        reconcile(active, archived);
        assert.equal(active.items.size, archivedWins ? 0 : 1);
        assert.equal(archived.items.size, archivedWins ? 1 : 0);
        assert.deepEqual((archivedWins ? active : archived).cache.repaired, [[]]);
        assert.equal(collect([active, archived], "").count, 1);
    }
});

test("hiding archives pauses pagination and repeated toggles resume a single download", async () => {
    let calls = 0;
    const wait = Promise.withResolvers();
    const started = Promise.withResolvers();
    const data = fixture(async function* () {
        calls++;
        started.resolve();
        await wait.promise;
        yield { items: [old] };
        calls++;
        yield { items: [added] };
    }, undefined, "archived");
    const loading = data.load();
    await started.promise;
    data.pause();
    wait.resolve();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls, 1);
    assert.deepEqual(data.cache.saved, []);
    data.load();
    data.pause();
    data.load();
    await loading;
    assert.equal(calls, 2);
    assert.deepEqual(data.cache.saved, [[old, added]]);
});

test("permissions hide only the affected list until a successful retry", async () => {
    const active = fixture(null, snapshot);
    await active.load();
    const archived = fixture(async function* () {
        throw new GitHubError("denied", "permission");
    }, { items: [added], syncedAt: 1 }, "archived");
    await archived.load();
    assert.deepEqual(collect([active, archived], "").matches, [old]);
    assert.deepEqual(archived.cache.saved, []);
    archived.pages = async function* () { yield { items: [added] }; };
    await archived.load(true);
    assert.deepEqual(collect([active, archived], "").matches, [old, added]);
});

test("targeted additions survive older refreshes without extending cache freshness", async () => {
    const waiting = Promise.withResolvers();
    const started = Promise.withResolvers();
    const data = fixture(async function* () {
        started.resolve();
        await waiting.promise;
        yield { items: [old] };
    }, snapshot);
    const loading = data.load(true);
    await started.promise;
    await data.add(added);
    assert.equal(data.syncedAt, snapshot.syncedAt);
    assert.deepEqual(data.cache.repaired[0], [old, added]);
    waiting.resolve();
    await loading;
    assert.deepEqual(data.cache.saved[0], [old, added]);
    assert.deepEqual([...data.items.values()], [old, added]);
});
