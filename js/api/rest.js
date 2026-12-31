import { check } from "./client.js";

export async function currentUser(request) {
    const { body } = await request("/user");
    check(Number.isSafeInteger(body?.id) && body.id > 0);
    return body;
}

export async function authenticate(request) {
    return (await currentUser(request)).id;
}

function nextPage(link, page, endpoint) {
    if (!link) return null;
    const links = link.split(/,\s*(?=<)/);
    const next = links.filter(part => /;\s*rel\s*=\s*(?:"next"|next)(?:\s*;|\s*$)/i.test(part));
    if (!next.length) return null;
    check(next.length === 1);
    const match = next[0].match(/^\s*<([^>]+)>/);
    check(match && URL.canParse(match[1]));
    const url = new URL(match[1]);
    check(url.origin === "https://api.github.com" && url.pathname === endpoint
        && !url.username && !url.password && !url.hash
        && url.searchParams.getAll("page").length === 1
        && url.searchParams.get("page") === String(page + 1)
        && (!url.searchParams.has("per_page") || url.searchParams.get("per_page") === "100"));
    return url;
}

export async function* pages(request, endpoint, signal, params = "") {
    let path = endpoint + "?per_page=100&page=1" + params;
    for (let page = 1; path; page++) {
        const { body, headers } = await request(path, signal);
        check(Array.isArray(body));
        path = nextPage(headers.get("link"), page, endpoint);
        yield body;
    }
}

export async function* organizations(request, signal) {
    for await (const body of pages(request, "/user/orgs", signal)) {
        const items = body.map(org => {
            check(Number.isSafeInteger(org?.id) && org.id > 0 && typeof org.login === "string"
                && org.login && typeof org.avatar_url === "string");
            return {
                id: org.id, login: org.login, avatarUrl: org.avatar_url,
                url: `https://github.com/orgs/${encodeURIComponent(org.login)}/repositories`,
            };
        });
        yield { items };
    }
}
