import { repositoryCreationConfig as config } from "../config.js";
import { element } from "../view.js";
import { Creation } from "./repository-creation.js";

const messages = {
    success: "Repository created successfully.",
    warning: "Repository created with warnings.",
    incomplete: "Repository created with incomplete configuration.",
    failed: "Repository creation failed.",
    unknown: "Creation outcome unknown.",
};

export function creationDialog(request, user, orgs, update, signOut, signal) {
    const field = key => document.getElementById("creation-" + key);
    const dialog = field("dialog");
    const trigger = document.getElementById("create-repository");
    const form = field("form");
    const name = field("name");
    const owner = field("owner");
    const submit = field("submit");
    const progress = field("progress");
    const result = field("result");
    const open = field("open");
    const { defaultTemplate: template, defaultCollaborator } = config;
    let job;

    function preview() {
        field("preview").textContent = owner.value + "/" + (name.value || "…");
    }

    function reset() {
        job = null;
        form.reset();
        field("fields").disabled = field("fields").hidden = false;
        field("advanced").open = false;
        field("visibility").value = config.defaultVisibility;
        field("settings").checked = config.copyRepositorySettings;
        field("protection").checked = config.copyBranchProtection;
        field("invite").checked = defaultCollaborator.enabled;
        field("invite-label").textContent = `Add ${defaultCollaborator.username} as a collaborator with write access`;
        field("template").value = template.owner + "/" + template.repository;
        owner.replaceChildren(new Option(user.login, user.login));
        if (!orgs.denied) {
            for (const org of orgs.items.values()) owner.add(new Option(org.login, org.login));
        }
        progress.replaceChildren();
        result.textContent = "";
        submit.disabled = submit.hidden = false;
        submit.textContent = "Create";
        field("cancel").textContent = "Close";
        trigger.textContent = "Create repository";
        field("another").hidden = open.hidden = true;
        preview();
        name.focus();
    }

    function render() {
        if (signal.aborted) return;
        const { target, running, outcome, steps, message, uncertain } = job;
        const locked = running || !!target || uncertain;
        field("fields").disabled = field("fields").hidden = locked;
        field("another").hidden = running || !locked;
        submit.disabled = running;
        submit.hidden = running || uncertain || outcome === "success" || (outcome === "warning" && !job.warning);
        submit.textContent = target ? "Retry" : "Create";
        field("cancel").textContent = running ? "Run in background" : "Close";
        trigger.textContent = running ? "Creating…" : outcome === "incomplete" ? "Resume creation" : "Create repository";
        open.hidden = !target;
        if (target) open.href = `https://github.com/${target.owner}/${target.name}`;
        const { owner, name, visibility } = job.options;
        progress.replaceChildren();
        if (locked) {
            progress.append(element("strong", "d-block mb-2 text-break", `${owner}/${name} · ${visibility}`));
            for (const step of steps.values()) {
                const row = element("div", "d-flex justify-content-between gap-2 py-1", step.label);
                const style = step.status === "Failed" ? "text-danger" : step.status === "Completed" ? "text-success" : "";
                row.append(element("span", style + " text-nowrap", step.status));
                progress.append(row);
            }
        }
        result.className = "mt-2 text-break " + (outcome === "success" ? "text-success" : "text-danger-emphasis");
        result.textContent = [messages[outcome], message].filter(Boolean).join(" ");
    }

    trigger.addEventListener("click", () => {
        if (!job || job.outcome === "failed") reset();
        dialog.showModal();
        if (!field("fields").disabled) name.focus();
    }, { signal });
    for (const key of ["close", "cancel"]) {
        field(key).addEventListener("click", () => {
            dialog.close();
            if (job?.outcome === "success") reset();
        }, { signal });
    }
    field("another").addEventListener("click", reset, { signal });
    name.addEventListener("input", preview, { signal });
    owner.addEventListener("change", preview, { signal });
    form.addEventListener("submit", event => {
        event.preventDefault();
        if (job?.running || submit.hidden) return;
        if (!job?.target) {
            const options = {
                owner: owner.value, name: name.value, description: field("description").value,
                template, visibility: field("visibility").value, settings: field("settings").checked,
                protection: field("protection").checked, invite: field("invite").checked,
            };
            job = new Creation({ request, user, options, update, changed: render, signOut });
        }
        job.run();
    }, { signal });
    signal.addEventListener("abort", () => {
        dialog.close();
        form.reset();
        owner.replaceChildren();
        field("preview").textContent = result.textContent = progress.textContent = "";
        open.removeAttribute("href");
        trigger.textContent = "Create repository";
    });
}
