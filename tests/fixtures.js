export function node(index, archived = false, owner = "Example") {
    const name = "repo-" + String(index).padStart(5, "0");
    return {
        id: "R_" + index, name, nameWithOwner: owner + "/" + name,
        url: "https://github.com/" + owner + "/" + name, description: "Private project " + index,
        owner: { login: owner, avatarUrl: "https://avatars.githubusercontent.com/u/123?s=64" },
        pushedAt: null, updatedAt: "2026-07-01T12:00:00Z", visibility: "PRIVATE",
        isFork: false, isArchived: archived,
    };
}

export function page(nodes, totalCount = nodes.length, endCursor = null) {
    return {
        data: {
            viewer: { repositories: {
                nodes, totalCount, pageInfo: { hasNextPage: endCursor !== null, endCursor },
            } },
            rateLimit: { remaining: 4999, cost: 1, resetAt: "2030-01-01T00:00:00Z" },
        },
    };
}

export function batch({ archived, cursor }, count, offset = 0) {
    const start = Number(cursor);
    const end = Math.min(start + 100, count);
    const nodes = Array.from({ length: end - start }, (_, i) => node(start + i + offset, archived));
    return page(nodes, count, end < count ? String(end) : null);
}
