import { GitHubError } from "../api/client.js";
import { branch, destination, files, write } from "../api/repositories.js";
import { addClassicRule, classicRules } from "../api/branch-protection.js";
import { rulesets } from "../api/rulesets.js";

// GitHub may reorder fields, actors, checks and rule conditions.
function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    if (value && typeof value === "object") {
        return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
    }
    return value;
}

function equivalent(left, right) {
    return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

async function reconcileRules(expected, actual, key, label, create) {
    const seen = new Set();
    for (const rule of expected) {
        const name = rule[key];
        const matches = actual.filter(other => other[key] === name);
        if (seen.has(name) || matches.length > 1 || (matches.length && !equivalent(rule, matches[0]))) {
            throw new GitHubError(`${label} "${name}" differs or is ambiguous. Review it on GitHub before retrying.`);
        }
        seen.add(name);
        if (matches.length) continue;
        if (!create) throw new GitHubError(`Missing ${label} "${name}".`);
        await create(rule);
    }
    if (actual.some(rule => !seen.has(rule[key]))) throw new GitHubError("Unexpected " + label + " on the destination.");
}

export async function protection(request, target, source, apply = false) {
    const classic = await classicRules(request, target, target.owner);
    await reconcileRules(source.classic, classic, "pattern", "branch protection rule",
        apply && (rule => addClassicRule(request, target, rule)));
    const sets = await rulesets(request, target, target.owner);
    await reconcileRules(source.rulesets, sets, "name", "repository ruleset",
        apply && (rule => write(request, target, "/rulesets", "POST", rule)));
}

export async function verify(request, target, source) {
    const repo = await destination(request, target);
    if (repo.is_template || repo.fork) throw new GitHubError("Expected an independent, non-template repository.");
    if (repo.default_branch !== source.branch) throw new GitHubError("Default branch differs from the template.");
    const mismatches = Object.keys(source.settings).filter(key => repo[key] !== source.settings[key]);
    if (mismatches.length) throw new GitHubError("Settings differ from the template: " + mismatches.join(", ") + ".");
    const head = await branch(request, target.path, source.branch);
    const tree = await files(request, target.path, head);
    for (const [path, sha] of source.files) {
        if (tree.get(path) !== sha) throw new GitHubError("Missing or changed template file: " + path);
    }
    if (source.classic) await protection(request, target, source);
    return repo;
}
