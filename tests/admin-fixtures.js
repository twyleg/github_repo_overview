export const templatePath = "/repos/twyleg/template_project_blank";
export const user = { id: 42, login: "tester" };

export function restRepo(owner, name, id) {
    return {
        owner: { login: owner, avatar_url: "https://avatars.githubusercontent.com/u/1" },
        name, id, node_id: "R_admin_" + id, full_name: owner + "/" + name,
        private: true, visibility: "private", is_template: false, default_branch: "main",
        allow_merge_commit: true, has_projects: true, has_discussions: false, allow_rebase_merge: false,
        allow_auto_merge: false, delete_branch_on_merge: true, allow_update_branch: true,
        merge_commit_message: "PR_BODY", squash_merge_commit_title: "PR_TITLE",
        squash_merge_commit_message: "COMMIT_MESSAGES", web_commit_signoff_required: false,
        description: "A private project", archived: false, fork: false, updated_at: "2026-03-01T10:00:00Z",
    };
}

const empty = { nodes: [], totalCount: 0, pageInfo: { hasNextPage: false } };
export function classicRule() {
    return {
        id: "B_1", pattern: "release/*", requiresApprovingReviews: true, requiredApprovingReviewCount: 2,
        requiresCommitSignatures: true, requiresLinearHistory: true, blocksCreations: false,
        allowsForcePushes: false, allowsDeletions: false, isAdminEnforced: true,
        requiresStatusChecks: true, requiresStrictStatusChecks: true, requiresCodeOwnerReviews: true,
        dismissesStaleReviews: true, restrictsReviewDismissals: false, restrictsPushes: true,
        requiresDeployments: false, requiredDeploymentEnvironments: [],
        requiresConversationResolution: true, requireLastPushApproval: true, lockBranch: false,
        lockAllowsFetchAndMerge: false, requiredStatusCheckContexts: ["build"],
        requiredStatusChecks: [{ context: "build", app: { id: "A_1" } }],
        pushAllowances: { ...empty, nodes: [{ actor: { id: "U_1", __typename: "User" } }], totalCount: 1 },
        reviewDismissalAllowances: empty, bypassPullRequestAllowances: empty, bypassForcePushAllowances: empty,
    };
}

export function github(owner = user.login) {
    const path = "/repos/" + owner + "/sample";
    const source = {
        ...restRepo("twyleg", "template_project_blank", 1),
        default_branch: "stable", has_issues: false, has_wiki: true, allow_squash_merge: true,
        merge_commit_title: "PR_TITLE", is_template: true, private: false, visibility: "public",
    };
    const ruleset = {
        id: 7, name: "tags", node_id: "RS1", source_type: "Repository", source: source.full_name,
        target: "tag", enforcement: "active", conditions: { ref_name: { include: ["~ALL"], exclude: [] } },
        rules: [{ id: 1, type: "deletion" }], bypass_actors: [{ actor_type: "Integration", actor_id: 44, bypass_mode: "always" }],
    };
    const state = {
        path, source, ruleset, calls: [], rules: [classicRule()], applied: [], sets: [], pending: [], missing: 0,
        repo: restRepo(owner, "sample", 2), exists: false,
    };
    state.respond = (url, method, data) => {
        const call = { url, method, data };
        state.calls.push(call);
        const override = state.override?.(call);
        if (override) return override;
        const endpoint = url.split("?")[0];
        const src = endpoint.startsWith(templatePath);
        const repo = src ? source : state.repo;
        const suffix = endpoint.slice((src ? templatePath : path).length);
        if (endpoint === "/user") return [200, user];
        if (endpoint === "/users/twyleg-agent") return [200, { login: "twyleg-agent", type: "User" }];
        if (endpoint === "/graphql") {
            if (data.query.includes("CanCreate")) return [200, { data: { organization: { viewerCanCreateRepositories: true } } }];
            if (data.query.includes("mutation Protect")) {
                state.applied.push(structuredClone(state.rules[0]));
                return [200, { data: { createBranchProtectionRule: { branchProtectionRule: { id: "B" } } } }];
            }
            const template = data.variables.owner === source.owner.login;
            const connection = { nodes: template ? state.rules : state.applied, pageInfo: { hasNextPage: false } };
            return [200, { data: { repository: { id: template ? source.node_id : state.repo.node_id, branchProtectionRules: connection } } }];
        }
        if (endpoint === templatePath + "/generate") {
            state.exists = true;
            return [201, state.repo];
        }
        if (!src && (!state.exists || state.missing-- > 0)) return [404, {}];
        if (!suffix && method === "GET") return [200, repo];
        if (suffix === "/branches/" + repo.default_branch) return [200, { commit: { sha: "abc" } }];
        if (suffix === "/git/trees/abc") return [200, { tree: [{ path: ".github/CODEOWNERS", sha: "123", type: "blob" }] }];
        if (suffix === "/rulesets" && method === "GET") {
            return [200, [{ id: 4, source_type: "Organization" }, ...(src ? [ruleset] : state.sets)]];
        }
        if (suffix === "/rulesets/7" && src) return [200, ruleset];
        if (suffix === "/rulesets/8") return [200, state.sets[0]];
        if (suffix === "/rulesets" && method === "POST") {
            state.sets.push({ ...data, id: 8, source_type: "Repository", source: repo.full_name });
            return [201, state.sets[0]];
        }
        if (endpoint === path && method === "PATCH") return [200, Object.assign(repo, data)];
        if (suffix === "/branches/main/rename") {
            repo.default_branch = data.new_name;
            return [201, {}];
        }
        if (suffix === "/collaborators/twyleg-agent/permission") return [200, { permission: state.access ?? "none" }];
        if (suffix === "/invitations") return [200, state.pending];
        if (suffix === "/collaborators/twyleg-agent" && method === "PUT") {
            state.pending.push({ invitee: { login: "twyleg-agent" }, permissions: "write" });
            return [201, state.pending[0]];
        }
        throw new Error("Unexpected request " + method + " " + url);
    };
    return state;
}
