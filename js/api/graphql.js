import { check } from "./client.js";

export const repositoryQuery = `
    query GetRepositories($cursor: String, $archived: Boolean!) {
        viewer {
            repositories(
                first: 100
                after: $cursor
                isArchived: $archived
                ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]
                orderBy: { field: NAME, direction: ASC }
            ) {
                totalCount
                nodes {
                    id name nameWithOwner url description pushedAt updatedAt visibility isArchived isFork
                    owner { login avatarUrl(size: 64) }
                }
                pageInfo { hasNextPage endCursor }
            }
        }
        rateLimit { cost remaining resetAt }
    }
`;

export function repository(node, archived) {
    check(node?.owner && node.isArchived === archived && typeof node.isFork === "boolean"
        && [node.id, node.name, node.nameWithOwner, node.url, node.owner.login, node.owner.avatarUrl]
            .every(value => typeof value === "string" && value)
        && node.url.startsWith("https://github.com/")
        && (node.description === null || typeof node.description === "string")
        && (node.pushedAt === null || Number.isFinite(Date.parse(node.pushedAt)))
        && Number.isFinite(Date.parse(node.updatedAt))
        && ["PUBLIC", "PRIVATE", "INTERNAL"].includes(node.visibility));
    return {
        id: node.id, name: node.name, fullName: node.nameWithOwner, url: node.url,
        description: node.description, owner: node.owner.login, avatarUrl: node.owner.avatarUrl,
        pushedAt: node.pushedAt, updatedAt: node.updatedAt, visibility: node.visibility,
        archived, fork: node.isFork,
    };
}

export async function* repositories(request, archived, signal) {
    const cursors = new Set();
    const ids = new Set();
    let cursor = null;
    while (true) {
        const { body } = await request("/graphql", signal, {
            api: "graphql", query: repositoryQuery,
            variables: { cursor, archived },
        });
        const connection = body.data?.viewer?.repositories;
        const rate = body.data?.rateLimit;
        check(connection && Number.isInteger(rate?.cost) && Number.isInteger(rate.remaining)
            && Number.isFinite(Date.parse(rate.resetAt)));
        const { nodes, totalCount, pageInfo } = connection;
        check(Array.isArray(nodes) && Number.isSafeInteger(totalCount) && totalCount >= 0
            && typeof pageInfo?.hasNextPage === "boolean");
        const items = nodes.map(node => repository(node, archived));
        for (const item of items) ids.add(item.id);
        if (pageInfo.hasNextPage) {
            cursor = pageInfo.endCursor;
            check(items.length && typeof cursor === "string" && cursor.trim() && !cursors.has(cursor));
            cursors.add(cursor);
        } else {
            // A truncated response, even without GraphQL errors, cannot replace a complete list.
            check(ids.size === totalCount);
        }
        yield { items, total: totalCount, rate };
        if (!pageInfo.hasNextPage) return;
    }
}
