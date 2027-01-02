import { invitations, respond } from "../api/invitations.js";
import { explain } from "../api/client.js";
import { invitationConfig } from "../config.js";

export function matchesInvitation({ repository: repo, inviter }, filter) {
    return [repo?.name, repo?.owner?.login, repo?.full_name, repo?.description, inviter?.login]
        .some(value => typeof value === "string" && value.toLowerCase().includes(filter.toLowerCase()));
}

export class Inbox {
    items = [];
    handled = new Set();
    busy = new Map();
    errors = new Map();
    syncedAt = null;
    error = "";
    notice = "";
    noticeType = "success";

    constructor(request, changed, accepted, signOut) {
        this.request = request;
        this.changed = changed;
        this.accepted = accepted;
        this.signOut = signOut;
    }

    get fresh() {
        return this.syncedAt !== null && Date.now() - this.syncedAt < invitationConfig.maxAgeMs;
    }

    async load(force = false) {
        if (this.loading) return;
        if (!force && this.fresh) return;
        this.loading = true;
        this.error = "";
        this.changed();
        try {
            const items = await invitations(this.request);
            if (!this.reloadAfterAction) {
                this.items = items.filter(item => !this.handled.has(item.id));
                this.syncedAt = Date.now();
            }
        } catch (error) {
            if (error.kind === "auth") return this.signOut(error.message);
            this.error = error.kind === "permission"
                ? "Repository invitations could not be retrieved. Check your GitHub token permissions."
                : "Could not refresh invitations. " + explain(error);
        } finally {
            this.loading = false;
            this.changed();
            if (this.reloadAfterAction) {
                this.reloadAfterAction = false;
                await this.load(true);
            }
        }
    }

    async act(item, accept) {
        const { id, repository } = item;
        if (this.busy.has(id) || this.handled.has(id) || !this.items.some(entry => entry.id === id)) return;
        this.busy.set(id, accept ? "accept" : "decline");
        this.errors.delete(id);
        this.notice = "";
        this.changed();
        try {
            await respond(this.request, id, accept);
        } catch (error) {
            this.busy.delete(id);
            if (error.kind === "auth") return this.signOut(error.message);
            if ([404, 410, 422].includes(error.status)) {
                this.noticeType = "warning";
                this.notice = "Invitation unavailable. It may have expired, been withdrawn or already been handled.";
                this.syncedAt = null;
                this.changed();
                if (this.loading) this.reloadAfterAction = true;
                else await this.load(true);
                return;
            }
            this.errors.set(id, explain(error));
            this.changed();
            return;
        }

        this.handled.add(id);
        this.busy.delete(id);
        this.items = this.items.filter(entry => entry.id !== id);
        const name = repository?.full_name ?? "repository";
        this.noticeType = "success";
        this.notice = (accept ? "Accepted" : "Declined") + " invitation to " + name + ".";
        this.changed();
        if (accept) {
            try {
                await this.accepted(repository);
            } catch (error) {
                if (error.kind === "auth") return this.signOut(error.message);
                this.noticeType = "warning";
                this.notice = `Accepted invitation to ${name}. Could not update Repos. Refresh Repos to retry. ` + explain(error);
                this.changed();
            }
        }
    }
}
