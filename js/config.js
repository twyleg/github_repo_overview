const hour = 60 * 60 * 1000;

export const datasets = {
    active: { maxAge: hour, version: 1 },
    archived: { maxAge: 24 * hour, version: 1 },
    organizations: { maxAge: 24 * hour, version: 1 },
};

export const filterDelay = 100;

export const invitationConfig = { maxAgeMs: 60 * 1000 };

export const repositoryCreationConfig = {
    defaultTemplate: { owner: "twyleg", repository: "template_project_blank" },
    defaultVisibility: "private",
    copyRepositorySettings: true,
    copyBranchProtection: true,
    defaultCollaborator: { username: "twyleg-agent", permission: "push", enabled: false },
};
