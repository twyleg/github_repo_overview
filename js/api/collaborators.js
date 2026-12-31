import { repositoryCreationConfig } from "../config.js";
import { check, GitHubError } from "./client.js";
import { pages } from "./rest.js";
import { write } from "./repositories.js";

const { username, permission } = repositoryCreationConfig.defaultCollaborator;
const suffix = "/collaborators/" + username;

export async function lookupCollaborator(request) {
    const { body } = await request("/users/" + username);
    check(body.login?.toLowerCase() === username && body.type === "User");
}

async function access(request, target) {
    try {
        const { body } = await request(target.path + suffix + "/permission");
        if (["write", "admin", "push"].includes(body.permission)) return "already has write access";
        if (!["none", "read", "pull", "triage"].includes(body.permission)) {
            throw new GitHubError("Could not verify the collaborator’s permission level.");
        }
    } catch (error) {
        if (error.status !== 404) throw error;
    }
    for await (const invitations of pages(request, target.path + "/invitations")) {
        const pending = invitations.find(item => item.invitee?.login?.toLowerCase() === username);
        if (!pending) continue;
        if (!["write", "push"].includes(pending.permissions)) {
            throw new GitHubError("An existing invitation has different permissions. Review it on GitHub.");
        }
        return "has a pending write invitation";
    }
}

export async function invite(request, target, personal, state) {
    const existing = await access(request, target);
    if (existing) return `${username} ${existing}.`;
    if (!state.sent) {
        check(permission === "push");
        const response = await write(request, target, suffix, "PUT", personal ? undefined : { permission });
        state.sent = true;
        state.created = response.status === 201;
    }
    const result = await access(request, target);
    if (!result) throw new GitHubError("Could not confirm write access or a pending invitation. Retry verification.");
    return state.created ? `Write invitation sent to ${username}.` : `${username} ${result}.`;
}
