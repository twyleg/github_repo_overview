import { repositoryCreationConfig as config } from "../config.js";
import { element, icon, notify } from "../ui.js";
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
    const triggerLabel = trigger.querySelector("span");
    const triggerIcon = trigger.querySelector("use");
    function setTrigger(label, symbol) {
        triggerLabel.textContent = label;
        trigger.title = label;
        triggerIcon.setAttribute("href", "css/icons.svg#" + symbol);
        trigger.classList.toggle("loading", symbol === "refresh");
    }
    let job;

    function visibility() {
        const value = field("visibility").value;
        document.querySelector(".visibility use").setAttribute("href", "css/icons.svg#" + value);
        document.getElementById("visibility-hint").textContent = value === "private"
            ? "Only people with access" : "Visible to everyone";
    }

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
        setTrigger("Create repository", "plus");
        field("another").hidden = open.hidden = true;
        visibility();
        preview();
        name.focus();
    }

    function render() {
        if (signal.aborted) return;
        const { target, running, outcome, steps, message, uncertain } = job;
        const locked = running || !!target || uncertain;
        const starting = running && (!field("fields").disabled || !submit.hidden);
        field("fields").disabled = field("fields").hidden = locked;
        field("another").hidden = running || !locked;
        submit.disabled = running;
        submit.hidden = running || uncertain || outcome === "success" || (outcome === "warning" && !job.warning);
        submit.textContent = target ? "Retry" : "Create";
        field("cancel").textContent = running ? "Run in background" : "Close";
        if (running) setTrigger("Creating…", "refresh");
        else if (outcome === "incomplete" || outcome === "unknown") setTrigger("Resume creation", "warning");
        else setTrigger("Create repository", "plus");
        open.hidden = !target;
        if (target) open.href = `https://github.com/${target.owner}/${target.name}`;
        const { owner, name, visibility } = job.options;
        progress.replaceChildren();
        if (locked) {
            progress.append(element("strong", "d-block mb-2 text-break", `${owner}/${name} · ${visibility}`));
            const list = element("ol", "steps");
            const symbols = {
                Pending: "pending", "In progress": "refresh", Completed: "success",
                Skipped: "skip", Warning: "warning", Failed: "error",
            };
            for (const step of steps.values()) {
                const symbol = symbols[step.status];
                const row = element("li", symbol === "refresh" ? "loading" : symbol);
                row.append(icon(symbol), element("span", "", step.label), element("strong", "", step.status));
                if (step.status === "Failed") row.append(element("p", "", step.error));
                list.append(row);
            }
            progress.append(list);
        }
        result.className = outcome === "success" ? "success" : outcome === "warning" ? "warning" : "error";
        const inlineError = locked && [...steps.values()].some(step => step.status === "Failed");
        result.textContent = [messages[outcome], !inlineError && message].filter(Boolean).join(" ");
        if (dialog.open && starting) field("cancel").focus();
        if (dialog.open && outcome === "failed") name.focus();
        if (!running && outcome && !dialog.open) {
            notify(messages[outcome] + " " + owner + "/" + name, result.className, "creation-notice");
        }
    }

    trigger.addEventListener("click", () => {
        document.getElementById("creation-notice")?.remove();
        if (!job) reset();
        dialog.showModal();
        if (!field("fields").disabled) name.focus();
    }, { signal });
    for (const key of ["close", "cancel"]) {
        field(key).addEventListener("click", () => dialog.close(), { signal });
    }
    dialog.addEventListener("close", () => {
        if (job?.outcome === "success" || job?.outcome === "failed") reset();
    }, { signal });
    field("another").addEventListener("click", reset, { signal });
    field("visibility").addEventListener("change", visibility, { signal });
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
        job = null;
        form.reset();
        owner.replaceChildren();
        field("preview").textContent = result.textContent = progress.textContent = "";
        open.removeAttribute("href");
        setTrigger("Create repository", "plus");
    });
}
