import { GitHubError } from "./api/client.js";
import { datasets } from "./config.js";

function byId(items) {
    return new Map(items.map(item => [item.id, item]));
}

export class Dataset {
    items = new Map();
    additions = new Map();
    syncedAt = null;
    progress = null;
    error = "";
    denied = false;
    checkedCache = false;
    controller = null;
    paused = false;

    constructor(name, cache, pages, changed, signOut) {
        this.name = name;
        this.cache = cache.forDataset(name);
        this.pages = pages;
        this.changed = changed;
        this.signOut = signOut;
    }

    get fresh() {
        return this.syncedAt !== null && Date.now() - this.syncedAt < datasets[this.name].maxAge;
    }

    get loading() {
        return this.controller !== null;
    }

    // Let an in-flight page finish but never start another while archives are hidden.
    pause() {
        this.paused = true;
    }

    resume() {
        this.paused = false;
        this.unpause?.();
        this.unpause = null;
    }

    cancel() {
        this.controller?.abort();
        this.controller = null;
        this.resume();
        this.progress = null;
        this.checkedCache = false;
        if (!this.syncedAt) this.items.clear();
    }

    // Keep confirmed additions through an older in-flight list request. Only
    // repair a complete snapshot, preserving its original freshness deadline.
    async add(item) {
        this.items = new Map(this.items).set(item.id, item);
        if (this.loading || !this.syncedAt) this.additions.set(item.id, item);
        this.changed();
        if (this.syncedAt) await this.cache.repair([...this.items.values()], this.syncedAt);
    }

    mergeAdditions(items) {
        for (const [id, item] of this.additions) items.set(id, item);
        return items;
    }

    async load(force = false) {
        this.resume();
        if (this.loading) {
            if (force) this.force = true;
            return;
        }
        if (!force && this.fresh && !this.error) return;
        this.force = force;
        this.progress = null;
        this.controller = new AbortController();
        const { signal } = this.controller;
        this.error = "";
        this.changed();
        try {
            if (!this.checkedCache) {
                const snapshot = await this.cache.read();
                if (signal.aborted) return;
                this.checkedCache = true;
                if (snapshot) {
                    this.items = this.mergeAdditions(byId(snapshot.items));
                    this.syncedAt = snapshot.syncedAt;
                    this.changed();
                    if (!this.force && this.fresh) return;
                }
            }

            const pending = await this.cache.begin(signal);
            const staged = new Map();
            const pages = this.pages(signal);
            let cost = 0;
            while (true) {
                while (this.paused) await new Promise(resolve => { this.unpause = resolve; });
                if (signal.aborted) return;
                const { done, value } = await pages.next();
                if (signal.aborted) return;
                if (done) break;
                const { items, total, rate } = value;
                for (const item of items) staged.set(item.id, item);
                cost += rate?.cost ?? 0;
                this.progress = { loaded: staged.size, total, cost, remaining: rate?.remaining };
                if (!this.syncedAt) this.items = this.mergeAdditions(staged);
                this.changed();
            }

            const syncedAt = Date.now();
            this.mergeAdditions(staged);
            await this.cache.save([...staged.values()], syncedAt, pending, signal);
            if (signal.aborted) return;
            this.items = this.mergeAdditions(staged);
            this.syncedAt = syncedAt;
            this.denied = false;
        } catch (error) {
            if (signal.aborted) return;
            if (error.kind === "auth") {
                this.signOut(error.message);
                return;
            }
            if (error.kind === "permission") this.denied = true;
            this.error = error instanceof GitHubError ? error.message : "Could not reach GitHub.";
        } finally {
            if (!signal.aborted) {
                if (this.syncedAt && this.additions.size) {
                    this.mergeAdditions(this.items);
                    this.additions.clear();
                    await this.cache.repair([...this.items.values()], this.syncedAt);
                    if (signal.aborted) return;
                }
                this.controller = null;
                this.changed();
            }
        }
    }
}

// Reconcile complete snapshots only. A partial page must never invalidate a cached entry.
export function reconcile(active, archived) {
    if (!active.syncedAt || !archived.syncedAt) return;
    const [older, newer] = active.syncedAt < archived.syncedAt ? [active, archived] : [archived, active];
    let removed = false;
    for (const id of older.items.keys()) {
        if (newer.items.has(id)) {
            older.items.delete(id);
            removed = true;
        }
    }
    if (removed) older.cache.repair([...older.items.values()], older.syncedAt);
}
