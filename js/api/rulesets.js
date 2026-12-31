import { check, GitHubError } from "./client.js";
import { pages } from "./rest.js";

function rulesetInput(detail, source, owner) {
    const { name, target, enforcement, conditions, rules, bypass_actors } = detail;
    check(name && target && enforcement && Array.isArray(rules));
    // GitHub redacts the entire property when the caller lacks write access.
    if (!Array.isArray(bypass_actors)) {
        throw new GitHubError(`Cannot read bypass actors for ruleset ${name}. Check ruleset write access.`);
    }
    return {
        name, target, enforcement,
        ...(conditions && { conditions }),
        rules: rules.map(({ type, parameters }) => {
            check(type);
            return parameters == null ? { type } : { type, parameters };
        }),
        bypass_actors: bypass_actors.map(({ actor_type, actor_id, bypass_mode }) => {
            if (!actor_type || !bypass_mode || (actor_id == null && !["DeployKey", "OrganizationAdmin"].includes(actor_type))
                || (actor_type === "Team" && source.owner !== owner)) {
                throw new GitHubError(`Cannot resolve a bypass actor for ruleset ${name} in the destination.`);
            }
            return { actor_type, actor_id: actor_id ?? null, bypass_mode };
        }),
    };
}

export async function rulesets(request, repo, owner) {
    const endpoint = repo.path + "/rulesets";
    const result = [];
    const seen = new Set();
    for await (const page of pages(request, endpoint, undefined, "&includes_parents=false")) {
        for (const summary of page) {
            check(summary.source_type && Number.isSafeInteger(summary.id));
            if (summary.source_type !== "Repository" || seen.has(summary.id)) continue;
            seen.add(summary.id);
            const { body } = await request(endpoint + "/" + summary.id);
            check(body.source_type === "Repository" && (!body.source ||
                body.source.toLowerCase() === (repo.owner + "/" + repo.name).toLowerCase()));
            result.push(rulesetInput(body, repo, owner));
        }
    }
    return result;
}
