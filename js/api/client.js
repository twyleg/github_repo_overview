// Only display messages we control. GitHub and network errors can contain request details.
export class GitHubError extends Error {
    constructor(message, kind = "temporary") {
        super(message);
        this.kind = kind;
    }
}

export function check(condition) {
    if (!condition) throw new GitHubError("GitHub returned invalid or incomplete data.");
}

function limited(until) {
    return new GitHubError("GitHub rate limit reached. Retry after " + new Date(until).toLocaleString() + ".");
}

export function createClient(token) {
    const blockedUntil = { rest: 0, graphql: 0 };

    return async function request(url, signal, query) {
        const target = new URL(url, "https://api.github.com");
        check(target.origin === "https://api.github.com" && !target.username && !target.password);
        const api = query ? "graphql" : "rest";
        if (blockedUntil[api] > Date.now()) throw limited(blockedUntil[api]);

        const response = await fetch(target, {
            signal,
            method: query ? "POST" : "GET",
            body: query && JSON.stringify(query),
            cache: "no-store",
            credentials: "omit",
            redirect: "error",
            headers: {
                Accept: "application/vnd.github+json",
                Authorization: "Bearer " + token,
                ...(query ? { "Content-Type": "application/json" } : { "X-GitHub-Api-Version": "2022-11-28" }),
            },
        });
        const { headers, status } = response;
        if (status === 401) {
            throw new GitHubError("GitHub rejected the personal access token. Check its validity and reconnect.", "auth");
        }

        const body = await response.json().catch(() => null);
        const errors = Array.isArray(body?.errors) ? body.errors : [];
        const rate = body?.data?.rateLimit;
        const exhausted = headers.get("x-ratelimit-remaining") === "0" || rate?.remaining === 0;
        const failed = !response.ok || errors.length > 0 || body?.message;
        const retry = headers.get("retry-after");
        const isLimited = status === 429 || retry || /rate limit/i.test(body?.message)
            || errors.some(e => e?.type === "RATE_LIMITED" || /rate limit/i.test(e?.message));
        if (exhausted || isLimited) {
            const reset = exhausted && (Number(headers.get("x-ratelimit-reset")) * 1000 || Date.parse(rate?.resetAt));
            const after = retry && (Number.isFinite(+retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry));
            const until = Math.max(reset || 0, after || 0);
            blockedUntil[api] = Math.max(blockedUntil[api], until > Date.now() ? until : Date.now() + 60000);
            if (failed || isLimited) throw limited(blockedUntil[api]);
        }
        if (status === 403 || (target.pathname !== "/user" && headers.has("x-github-sso"))
            || errors.some(e => e?.type === "FORBIDDEN" || e?.type === "INSUFFICIENT_SCOPES"
                || /scope|permission/i.test(e?.message))) {
            throw new GitHubError("Access denied. Check token permissions, organization approval and SSO.", "permission");
        }
        if (!response.ok) throw new GitHubError(`GitHub request failed (HTTP ${status}).`);
        if (errors.some(e => e?.type === "RESOURCE_LIMITS_EXCEEDED" || /resource limit/i.test(e?.message))) {
            throw new GitHubError("GitHub stopped the query at a resource limit. Try again later.");
        }
        if (failed || (body?.errors && !Array.isArray(body.errors))) {
            throw new GitHubError("GitHub rejected the query or returned partial results.");
        }
        check(body);
        return { body, headers };
    };
}
