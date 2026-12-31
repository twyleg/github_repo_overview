import { check, GitHubError } from "./client.js";
import { repository } from "./graphql.js";
import { currentUser } from "./rest.js";

export function validName(name) {
    return typeof name === "string" && /^[a-zA-Z0-9._-]{1,100}$/.test(name)
        && !/^\.+$|\.git$/i.test(name);
}

export function repoPath(owner, name) {
    check(typeof owner === "string" && /^[\w-]+$/.test(owner) && validName(name));
    return `/repos/${owner}/${name}`;
}

export function overviewItem(repo) {
    const path = repoPath(repo.owner.login, repo.name);
    return repository({
        id: repo.node_id, name: repo.name, nameWithOwner: repo.full_name,
        url: "https://github.com/" + path.slice("/repos/".length),
        owner: { login: repo.owner.login, avatarUrl: repo.owner.avatar_url },
        description: repo.description ?? null, pushedAt: repo.pushed_at ?? null, updatedAt: repo.updated_at,
        visibility: repo.visibility?.toUpperCase() ?? (repo.private ? "PRIVATE" : "PUBLIC"),
        isArchived: repo.archived, isFork: repo.fork,
    }, repo.archived);
}

export async function preflight(request, user, options) {
    const { owner, name, visibility } = options;
    if (!validName(name)) {
        throw new GitHubError("Use 1–100 letters, numbers, dots, hyphens or underscores. Avoid dots alone and the .git suffix.");
    }
    const path = repoPath(owner, name);
    const template = repoPath(options.template.owner, options.template.repository);
    if (path.toLowerCase() === template.toLowerCase()) {
        throw new GitHubError("Choose a different name from the source template.");
    }
    check(["private", "public"].includes(visibility));
    const account = await currentUser(request);
    if (account.id !== user.id || !user.login || account.login !== user.login) {
        throw new GitHubError("The authenticated account changed. Reconnect before creating a repository.");
    }
    if (owner !== user.login) {
        const { body } = await request("/graphql", undefined, {
            api: "graphql",
            query: "query CanCreate($owner: String!) { organization(login: $owner) { viewerCanCreateRepositories } }",
            variables: { owner },
        });
        if (!body.data?.organization?.viewerCanCreateRepositories) {
            throw new GitHubError("Cannot create repositories in this organization. Check your role and token permissions.");
        }
    }
    try {
        await request(path);
    } catch (error) {
        if (error.status === 404) return;
        throw error;
    }
    throw new GitHubError("A repository with this name already exists. Choose a different name.");
}

export async function generate(request, source, { owner, name, visibility, description }) {
    const { body } = await request(source.path + "/generate", undefined, {
        method: "POST",
        body: { owner, name, description, private: visibility !== "public", include_all_branches: false },
    });
    check(Number.isSafeInteger(body?.id) && body.id > 0 && body.id !== source.id
        && body.node_id && body.node_id !== source.nodeId);
    return body;
}

export function assertIdentity(repo, target) {
    if (repo?.id !== target.id || repo.node_id !== target.nodeId
        || repo.owner?.login !== target.owner || repo.name !== target.name) {
        throw new GitHubError("Repository identity changed. Stopped to avoid configuring a different repository.");
    }
    if (repo.private !== (target.visibility === "private") || (repo.visibility && repo.visibility !== target.visibility)) {
        throw new GitHubError("Repository visibility differs from the selection. Check the repository on GitHub.");
    }
}

export async function destination(request, target) {
    const { body } = await request(target.path);
    assertIdentity(body, target);
    return body;
}

export async function write(request, target, suffix, method, body) {
    await destination(request, target);
    return request(target.path + suffix, undefined, { method, body });
}

export async function branch(request, path, name) {
    check(name && name !== "." && name !== "..");
    return (await request(path + "/branches/" + encodeURIComponent(name))).body;
}

export async function ready(request, target, expectedBranch, delay = ms => new Promise(resolve => setTimeout(resolve, ms))) {
    for (const ms of [0, 500, 1000, 2000, 4000, 8000, 8000]) {
        if (ms) await delay(ms);
        try {
            const repo = await destination(request, target);
            if (!repo.default_branch || (expectedBranch && expectedBranch !== repo.default_branch)) continue;
            const head = await branch(request, target.path, repo.default_branch);
            if (head.commit?.sha) return repo;
        } catch (error) {
            if (![404, 409, 502, 503].includes(error.status)) throw error;
        }
    }
    throw new GitHubError("The default branch and initial commit are not ready. Retry after GitHub finishes initialization.");
}

export async function files(request, path, head) {
    const sha = head.commit?.commit?.tree?.sha ?? head.commit?.sha;
    check(typeof sha === "string" && /^[a-zA-Z0-9]+$/.test(sha));
    const { body } = await request(path + "/git/trees/" + sha + "?recursive=1");
    if (body.truncated || !Array.isArray(body.tree)) throw new GitHubError("Cannot read the complete repository file tree.");
    const entries = body.tree.filter(entry => entry.type !== "tree");
    check(entries.length && entries.every(entry => entry.path && entry.sha));
    return new Map(entries.map(entry => [entry.path, entry.sha]));
}
