// Only display messages we control. GitHub and network errors can contain request details.
export class GitHubError extends Error {
    constructor(message, kind = "temporary", status) {
        super(message);
        this.kind = kind;
        this.status = status;
    }
}

export function check(condition) {
    if (!condition) throw new GitHubError("GitHub returned invalid or incomplete data.");
}

function limited(until) {
    return new GitHubError("GitHub rate limit reached. Retry after " + new Date(until).toLocaleString() + ".");
}

export function explain(error) {
    return error instanceof GitHubError ? error.message : "Could not reach GitHub. Check your connection.";
}

export function createClient(token, session) {
    // A background retry may still be waiting on a timer when the user disconnects.
    session?.addEventListener("abort", () => { token = ""; }, { once: true });
    const blockedUntil = { rest: 0, graphql: 0 };

    return async function request(url, signal, options = {}) {
        session?.throwIfAborted();
        const target = new URL(url, "https://api.github.com");
        check(target.origin === "https://api.github.com" && !target.username && !target.password);
        const { api = "rest", method = "GET", body: payload, query, variables } = options;
        const graphql = api === "graphql";
        check(graphql ? target.pathname === "/graphql" && query : api === "rest" && !query);
        const data = graphql ? { query, variables } : payload;
        if (blockedUntil[api] > Date.now()) throw limited(blockedUntil[api]);

        const response = await fetch(target, {
            signal: signal && session ? AbortSignal.any([signal, session]) : signal ?? session,
            method: graphql ? "POST" : method,
            body: JSON.stringify(data),
            cache: "no-store",
            credentials: "omit",
            redirect: "error",
            headers: {
                Accept: "application/vnd.github+json",
                Authorization: "Bearer " + token,
                ...(!graphql && { "X-GitHub-Api-Version": "2022-11-28" }),
                ...(data !== undefined && { "Content-Type": "application/json" }),
            },
        });
        const { headers, status } = response;
        if (status === 401) {
            throw new GitHubError("GitHub rejected the personal access token. Check its validity and reconnect.", "auth", status);
        }

        const text = status === 204 ? "" : await response.text();
        let body = null;
        if (text) {
            try { body = JSON.parse(text); } catch { /* Handle HTTP errors before malformed bodies. */ }
        }
        const errors = Array.isArray(body?.errors) ? body.errors : [];
        const rate = body?.data?.rateLimit;
        const exhausted = headers.get("x-ratelimit-remaining") === "0" || rate?.remaining === 0;
        const failed = !response.ok || errors.length > 0 || (graphql && body?.message);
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
        if (failed && [body?.message, ...errors.map(e => e?.message)].some(message =>
            /upgrade|make this repository public|not available (on|for)|paid plan/i.test(message))) {
            throw new GitHubError("GitHub plan restriction. Check feature availability for this owner and visibility.", "plan", status);
        }
        if (status === 403 || (target.pathname !== "/user" && headers.has("x-github-sso"))
            || errors.some(e => e?.type === "FORBIDDEN" || e?.type === "INSUFFICIENT_SCOPES"
                || /scope|permission/i.test(e?.message))) {
            throw new GitHubError("Access denied. Check token permissions, organization approval and SSO.", "permission", status);
        }
        if (status === 422) {
            throw new GitHubError("GitHub rejected the submitted values or found a conflict (HTTP 422).", "validation", status);
        }
        if (!response.ok) throw new GitHubError(`GitHub request failed (HTTP ${status}).`, "temporary", status);
        if (errors.some(e => e?.type === "RESOURCE_LIMITS_EXCEEDED" || /resource limit/i.test(e?.message))) {
            throw new GitHubError("GitHub stopped the query at a resource limit. Try again later.");
        }
        if (failed || (body?.errors && !Array.isArray(body.errors))) {
            throw new GitHubError("GitHub rejected the query or returned partial results.");
        }
        if (graphql || (method === "GET" && status !== 204) || text) check(body !== null);
        return { body, headers, status };
    };
}
