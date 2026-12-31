import { check, GitHubError } from "./client.js";

const fields = `
    pattern requiresApprovingReviews requiredApprovingReviewCount requiresCommitSignatures
    requiresLinearHistory blocksCreations allowsForcePushes allowsDeletions isAdminEnforced
    requiresStatusChecks requiresStrictStatusChecks requiresCodeOwnerReviews dismissesStaleReviews
    restrictsReviewDismissals restrictsPushes requiresDeployments requiredDeploymentEnvironments
    requiresConversationResolution requireLastPushApproval lockBranch lockAllowsFetchAndMerge
`;

const allowances = ["push", "reviewDismissal", "bypassPullRequest", "bypassForcePush"];

const actorFields = `
    totalCount
    pageInfo { hasNextPage endCursor }
    nodes { actor { __typename ... on Node { id } ... on Team { organization { login } } } }
`;

export const protectionQuery = `
    query Protection($owner: String!, $name: String!, $cursor: String) {
        repository(owner: $owner, name: $name) {
            id
            branchProtectionRules(first: 50, after: $cursor) {
                pageInfo { hasNextPage endCursor }
                nodes {
                    id ${fields}
                    requiredStatusCheckContexts
                    requiredStatusChecks { context app { id } }
                    ${allowances.map(key => `${key}Allowances(first: 100) { ${actorFields} }`).join("\n")}
                }
            }
        }
    }`;

export const protectionMutation = `
    mutation Protect($input: CreateBranchProtectionRuleInput!) {
        createBranchProtectionRule(input: $input) { branchProtectionRule { id } }
    }`;

async function actorNodes(request, rule, key) {
    const field = key + "Allowances";
    let page = rule[field];
    const total = page?.totalCount;
    const nodes = [];
    const seen = new Set();
    while (true) {
        check(Array.isArray(page?.nodes) && page.totalCount === total && typeof page.pageInfo?.hasNextPage === "boolean");
        nodes.push(...page.nodes);
        if (!page.pageInfo.hasNextPage) break;
        const cursor = page.pageInfo.endCursor;
        check(rule.id && cursor && !seen.has(cursor));
        seen.add(cursor);
        const { body } = await request("/graphql", undefined, {
            api: "graphql",
            query: `query MoreActors($id: ID!, $cursor: String!) {
                node(id: $id) {
                    ... on BranchProtectionRule { ${field}(first: 100, after: $cursor) { ${actorFields} } }
                }
            }`,
            variables: { id: rule.id, cursor },
        });
        page = body.data?.node?.[field];
    }
    if (nodes.length !== total || new Set(nodes.map(node => node?.actor?.id)).size !== total) {
        throw new GitHubError(`Incomplete ${key} allowances for ${rule.pattern}. Check access and retry.`);
    }
    return nodes;
}

async function ruleInput(request, rule, owner) {
    check(rule?.pattern);
    const input = {};
    for (const key of fields.trim().split(/\s+/)) {
        check(Object.hasOwn(rule, key));
        if (rule[key] != null) input[key] = rule[key];
    }
    for (const key of allowances) {
        const nodes = await actorNodes(request, rule, key);
        if (!nodes.length) continue;
        input[key + "ActorIds"] = nodes.map(({ actor }) => {
            if (!actor?.id || !["User", "App", "Team"].includes(actor.__typename)
                || (actor.__typename === "Team" && actor.organization?.login !== owner)) {
                throw new GitHubError(`Cannot resolve a ${key} actor for ${rule.pattern} in the destination.`);
            }
            return actor.id;
        });
    }
    if (rule.requiresDeployments && !rule.requiredDeploymentEnvironments?.length) {
        throw new GitHubError("GitHub omitted required environments for " + rule.pattern + ".");
    }
    if (rule.requiresStatusChecks && !Array.isArray(rule.requiredStatusChecks)) {
        throw new GitHubError("GitHub omitted required checks for " + rule.pattern + ".");
    }
    const checks = rule.requiredStatusChecks ?? [];
    if ((rule.requiredStatusCheckContexts ?? []).some(context => !checks.some(item => item.context === context))) {
        throw new GitHubError("GitHub omitted required status check details for " + rule.pattern + ".");
    }
    if (checks.length) input.requiredStatusChecks = checks.map(({ context, app }) => {
        check(context && (app === null || app?.id));
        return { context, appId: app?.id ?? "any" };
    });
    return input;
}

export async function classicRules(request, repo, owner) {
    const rules = [];
    const seen = new Set();
    let cursor = null;
    do {
        const { body } = await request("/graphql", undefined, {
            api: "graphql", query: protectionQuery, variables: { owner: repo.owner, name: repo.name, cursor },
        });
        const repository = body.data?.repository;
        const connection = repository?.branchProtectionRules;
        check(repository?.id === repo.nodeId && Array.isArray(connection?.nodes)
            && typeof connection.pageInfo?.hasNextPage === "boolean");
        for (const node of connection.nodes) rules.push(await ruleInput(request, node, owner));
        if (!connection.pageInfo.hasNextPage) break;
        cursor = connection.pageInfo.endCursor;
        check(cursor && !seen.has(cursor));
        seen.add(cursor);
    } while (true);
    return rules;
}

export async function addClassicRule(request, target, rule) {
    const { body } = await request("/graphql", undefined, {
        api: "graphql", query: protectionMutation,
        variables: { input: { repositoryId: target.nodeId, ...rule } },
    });
    check(body.data?.createBranchProtectionRule?.branchProtectionRule?.id);
}
