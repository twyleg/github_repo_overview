import { repositoryCreationConfig as config } from "../config.js";
import { explain } from "../api/client.js";
import { assertIdentity, destination, generate, preflight, ready, repoPath } from "../api/repositories.js";
import { invite, lookupCollaborator } from "../api/collaborators.js";
import { applySettings, templateConfiguration } from "./template-configuration.js";
import { protection, verify } from "./configuration-verification.js";

const collaborator = config.defaultCollaborator.username;

export class Creation {
    steps = new Map();
    invitation = {};
    running = false;
    outcome = "";
    message = "";

    constructor({ request, user, options, update, changed, signOut, delay }) {
        this.request = request;
        this.user = user;
        this.options = options;
        this.update = update;
        this.changed = changed;
        this.signOut = signOut;
        this.delay = delay;
        this.self = options.owner.toLowerCase() === collaborator;
        for (const [id, label] of [
            ["validate", "Validate name and owner"],
            ["read", "Read template configuration"],
            ["lookup", options.invite && !this.self && "Check " + collaborator + " account"],
            ["generate", "Create repository"],
            ["ready", "Wait for initialization"],
            ["settings", options.settings ? "Apply repository settings" : "Preserve default branch"],
            ["protect", options.protection && "Apply branch protection and rulesets"],
            ["verify", "Verify configuration"],
            ["invite", options.invite && "Invite " + collaborator],
            ["overview", "Update repository overview"],
        ]) {
            if (label) this.steps.set(id, { label, status: "Pending" });
        }
    }

    async step(id, operation) {
        const step = this.steps.get(id);
        if (!step || ["Completed", "Skipped"].includes(step.status) || (id === "settings" && step.status === "Warning")) return;
        this.current = id;
        step.status = "In progress";
        this.changed();
        await operation();
        step.status = "Completed";
        this.changed();
    }

    async run() {
        if (this.running || this.uncertain || this.outcome === "success") return;
        const { request, user, options, delay } = this;
        this.running = true;
        this.message = this.outcome = "";
        try {
            if (this.target) {
                // Initialization itself may still be returning 404 on a retry.
                if (this.steps.get("ready").status === "Completed") {
                    this.current = "verify";
                    await destination(request, this.target);
                }
                // Never rely on old verification when retrying a grant of access.
                if (this.steps.get("invite")?.status === "Failed") this.steps.get("verify").status = "Pending";
            } else {
                await this.step("validate", () => preflight(request, user, options));
                await this.step("read", async () => {
                    this.source = await templateConfiguration(request, options);
                });
                await this.step("lookup", () => lookupCollaborator(request));
                await this.step("generate", async () => {
                    const repo = await generate(request, this.source, options);
                    const { owner, name, visibility } = options;
                    this.target = { owner, name, visibility, path: repoPath(owner, name), id: repo.id, nodeId: repo.node_id };
                    assertIdentity(repo, this.target);
                    await this.publish(repo);
                });
            }
            const { source, target } = this;
            await this.step("ready", async () => {
                const repo = await ready(request, target, null, delay);
                if (this.warning) await this.publish(repo);
            });
            await this.step("settings", () => applySettings(request, target, source, delay));
            await this.step("protect", () => protection(request, target, source, true));
            await this.step("verify", async () => { this.verified = await verify(request, target, source); });
            if (options.invite && this.self) {
                this.steps.get("invite").status = "Skipped";
                this.message = "The collaborator owns this repository.";
            }
            await this.step("invite", async () => {
                this.message = await invite(request, target, user.login === target.owner, this.invitation);
            });
            await this.step("overview", () => this.publish(this.verified));
            if (this.warning) {
                this.steps.get("overview").status = "Warning";
                this.message += " Refresh Repos to update the overview. " + this.warning;
            }
            if (source.unavailable?.length) {
                this.steps.get("settings").status = "Warning";
                this.message += " GitHub did not expose these optional settings: " + source.unavailable.join(", ") + ".";
            }
            this.outcome = this.warning || source.unavailable?.length ? "warning" : "success";
        } catch (error) {
            if (error.kind === "auth") return this.signOut(error.message);
            const step = this.steps.get(this.current);
            step.status = "Failed";
            step.error = explain(error);
            this.outcome = this.target ? "incomplete" : "failed";
            if (this.current === "generate" && !this.target &&
                (!error.status || error.status >= 500 || error.status === 408)) {
                this.uncertain = true;
                this.outcome = "unknown";
                step.error += " Check GitHub before starting again. No automatic retry or configuration will run.";
            }
            if (this.current === "verify") {
                // Repair missing configuration on retry, preserving matching rules.
                for (const id of ["settings", "protect"]) {
                    if (this.steps.has(id)) this.steps.get(id).status = "Pending";
                }
            }
            if (this.target?.visibility === "private" && options.protection &&
                ["protect", "verify"].includes(this.current)) {
                step.error += " Check your plan’s private repository protection support. Visibility was not changed.";
            }
            this.message = step.label + " — " + step.error;
        } finally {
            this.running = false;
            this.changed();
        }
    }

    async publish(repo) {
        try {
            await this.update(repo);
            this.warning = "";
        } catch (error) {
            if (error.kind === "auth") throw error;
            this.warning = explain(error);
        }
    }
}
