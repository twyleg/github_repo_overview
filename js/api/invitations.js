import { check } from "./client.js";
import { pages } from "./rest.js";

const endpoint = "/user/repository_invitations";

export async function invitations(request) {
    const items = new Map();
    for await (const page of pages(request, endpoint)) {
        for (const item of page) {
            check(Number.isSafeInteger(item?.id) && item.id > 0);
            items.set(item.id, item);
        }
    }
    const timestamp = item => Date.parse(item.created_at) || 0;
    return [...items.values()].sort((a, b) => timestamp(b) - timestamp(a));
}

export function respond(request, id, accept) {
    check(Number.isSafeInteger(id) && id > 0);
    return request(endpoint + "/" + id, undefined, { method: accept ? "PATCH" : "DELETE" });
}
