import { check, GitHubError } from "../api/client.js";
import { branch, files, repoPath, ready, write } from "../api/repositories.js";
import { classicRules } from "../api/branch-protection.js";
import { rulesets } from "../api/rulesets.js";

const writable = [
    "has_issues", "has_wiki", "has_projects", "has_discussions",
    "allow_merge_commit", "allow_squash_merge", "allow_rebase_merge", "allow_auto_merge",
    "delete_branch_on_merge", "allow_update_branch", "merge_commit_title", "merge_commit_message",
    "squash_merge_commit_title", "squash_merge_commit_message", "web_commit_signoff_required",
];

export async function templateConfiguration(request, options) {
    const { owner, repository } = options.template;
    const path = repoPath(owner, repository);
    const { body } = await request(path);
    if (!body.is_template) throw new GitHubError("The source is not an enabled GitHub template.");
    check(body.id && body.node_id && body.default_branch);
    const head = await branch(request, path, body.default_branch);
    const source = {
        path, owner, name: repository, id: body.id, nodeId: body.node_id, branch: body.default_branch,
        files: await files(request, path, head), settings: {},
    };
    if (options.settings) {
        for (const key of writable) {
            if (body[key] != null) source.settings[key] = body[key];
        }
        // GitHub can return only public metadata with a successful HTTP status.
        if (body.has_issues == null || body.allow_merge_commit == null) {
            throw new GitHubError("Template settings are incomplete. Check your access to repository and merge settings.");
        }
        source.unavailable = writable.filter(key => !Object.hasOwn(body, key));
    }
    if (options.protection) {
        source.classic = await classicRules(request, source, options.owner);
        source.rulesets = await rulesets(request, source, options.owner);
    }
    return source;
}

export async function applySettings(request, target, source, delay) {
    const repo = await ready(request, target, null, delay);
    if (repo.default_branch !== source.branch) {
        await write(request, target, "/branches/" + encodeURIComponent(repo.default_branch) + "/rename",
            "POST", { new_name: source.branch });
        await ready(request, target, source.branch, delay);
    }
    const changes = Object.entries(source.settings).filter(([key, value]) => repo[key] !== value);
    if (changes.length) await write(request, target, "", "PATCH", Object.fromEntries(changes));
}
