// Copyright (C) 2024 twyleg

// Expire the legacy host-only cookie without reading it.
document.cookie = "token=; Max-Age=0; Path=/";

function addReposListElement(headline, link, avatar_url, content, age) {
    var reposListElement = document.getElementById("repos-list");

    var aElement = document.createElement("a");
    aElement.id = headline;
    aElement.className = "list-group-item list-group-item-action d-flex gap-3 py-3";
    aElement.setAttribute("aria-current", "true");
    aElement.setAttribute("href", link);

    var imgElement = document.createElement("img");
    imgElement.className = "rounded-circle flex-shrink-0";
    imgElement.setAttribute("src", avatar_url);
    imgElement.setAttribute("alt", "img");
    imgElement.setAttribute("width", "32");
    imgElement.setAttribute("height", "32");

    var layoutDivElement = document.createElement("div");
    layoutDivElement.className = "d-flex gap-2 w-100 justify-content-between";

    var containerDivElement = document.createElement("div");

    var h6Element = document.createElement("h6");
    h6Element.className = "mb-0";
    h6Element.textContent = headline;

    var pElement = document.createElement("p");
    pElement.className = "mb-0 opacity-75";
    pElement.textContent = content;

    var ageSmallElement = document.createElement("small");
    ageSmallElement.className = "opacity-50 text-nowrap";
    ageSmallElement.textContent = age;

    containerDivElement.appendChild(h6Element);
    containerDivElement.appendChild(pElement);

    layoutDivElement.appendChild(containerDivElement);
    layoutDivElement.appendChild(ageSmallElement);

    aElement.appendChild(imgElement);
    aElement.appendChild(layoutDivElement);

    reposListElement.appendChild(aElement);
}

function clearReposListElements() {
    var repoListElement = document.getElementById("repos-list");
    repoListElement.replaceChildren();
}

function removeReposListElement(id) {
    var repoListElement = document.getElementById("repos-list");
    var repoListEntryElement = repoListElement.querySelector('#'+id);
    repoListEntryElement.remove();
}


function addOrgsListElement(headline, link, avatar_url) {
    var orgsListElement = document.getElementById("orgs-list");
    
    var aElement = document.createElement("a");
    aElement.id = headline;
    aElement.className = "list-group-item list-group-item-action d-flex gap-3 py-3";
    aElement.setAttribute("aria-current", "true");
    aElement.setAttribute("href", link);
    
    var imgElement = document.createElement("img");
    imgElement.className = "rounded-circle flex-shrink-0";
    imgElement.setAttribute("src", avatar_url);
    imgElement.setAttribute("alt", "img");
    imgElement.setAttribute("width", "32");
    imgElement.setAttribute("height", "32");
    
    var layoutDivElement = document.createElement("div");
    layoutDivElement.className = "d-flex gap-2 w-100 justify-content-between";
    
    var containerDivElement = document.createElement("div");
    
    var h6Element = document.createElement("h6");
    h6Element.className = "mb-0";
    h6Element.textContent = headline;
    
    containerDivElement.appendChild(h6Element);
    
    layoutDivElement.appendChild(containerDivElement);
    
    aElement.appendChild(imgElement);
    aElement.appendChild(layoutDivElement);
    
    orgsListElement.appendChild(aElement);
}

function clearOrgsListElements() {
    var orgsListElement = document.getElementById("orgs-list");
    orgsListElement.replaceChildren();
}

function removeOrgsListElement(id) {
    var orgsListElement = document.getElementById("orgs-list");
    var orgsListEntryElement = orgsListElement.querySelector('#'+id);
    orgsListEntryElement.remove();
}


function githubRequest(path, token) {
    return fetch("https://api.github.com" + path, {
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        headers: {
            "Accept": "application/vnd.github+json",
            "Authorization": "Bearer " + token,
            "X-GitHub-Api-Version": "2022-11-28",
        },
    });
}

async function getPages(path, token, options = {}) {
    const items = [];
    const perPage = 100;
    for (let page = 1; ; page++) {
        const params = new URLSearchParams({ ...options, per_page: perPage, page });
        const response = await githubRequest(path + "?" + params, token);
        if (!response.ok) {
            throw new Error("GitHub list request failed");
        }

        const pageItems = await response.json();
        items.push(...pageItems);
        if (pageItems.length < perPage) {
            return items;
        }
    }
}

function getReposFilter() {
    let filterInputFieldElement = document.getElementById("repos-filter-input-field");
    return filterInputFieldElement.value;
}

function getOrgsFilter() {
    let filterInputFieldElement = document.getElementById("orgs-filter-input-field");
    return filterInputFieldElement.value;
}

function getRepoAgeInDays(repo) {
    let updatedTimestamp = Date.parse(repo.pushed_at);
    let dt = Date.now() - updatedTimestamp;
    return Math.floor(dt / (1000 * 60 * 60 * 24));
}


async function showRepos(repos) {

    let filter = getReposFilter();
    clearReposListElements();

    for (const repo of repos) {
        if (repo.full_name.includes(filter)) {
            let repoAgeInDays = getRepoAgeInDays(repo);
            addReposListElement(repo.full_name, repo.html_url, repo.owner.avatar_url, repo.description, repoAgeInDays+"d");
        }
    }
}

async function showOrgs(orgs) {

    let filter = getOrgsFilter();
    clearOrgsListElements();

    for (const org of orgs) {
        if (org.login.includes(filter)) {
            addOrgsListElement(org.login, `https://github.com/orgs/${org.login}/repositories`, org.avatar_url);
        }
    }
}

function showOverview(token) {
    const reposButton = document.getElementById("repos-button");
    const orgsButton = document.getElementById("orgs-button");
    const reposView = document.getElementById("repos-list-div");
    const orgsView = document.getElementById("orgs-list-div");

    function selectView(showingRepos) {
        reposView.hidden = !showingRepos;
        orgsView.hidden = showingRepos;
        reposButton.classList.toggle("active", showingRepos);
        orgsButton.classList.toggle("active", !showingRepos);
        reposButton.setAttribute("aria-current", showingRepos ? "page" : "false");
        orgsButton.setAttribute("aria-current", showingRepos ? "false" : "page");
    }

    reposButton.onclick = (event) => {
        event.preventDefault();
        selectView(true);
    };
    orgsButton.onclick = (event) => {
        event.preventDefault();
        selectView(false);
    };

    for (const [view, label, load, render] of [
        ["repos", "repositories", () => getPages("/user/repos", token, { sort: "full_name" }), showRepos],
        ["orgs", "organizations", () => getPages("/user/orgs", token), showOrgs],
    ]) {
        const reloadButton = document.getElementById(view + "-reload-button");
        const spinner = document.getElementById(view + "-loading-spinner");
        const status = document.getElementById(view + "-load-status");
        const filter = document.getElementById(view + "-filter-input-field");
        let items = [];
        let filterTimeout;

        async function reload() {
            reloadButton.disabled = true;
            spinner.hidden = false;
            status.textContent = "";
            try {
                items = await load();
                await render(items);
            } catch {
                status.textContent = "Could not load " + label + ". Use Reload to try again.";
            } finally {
                spinner.hidden = true;
                reloadButton.disabled = false;
            }
        }

        reloadButton.onclick = reload;
        filter.oninput = () => {
            clearTimeout(filterTimeout);
            filterTimeout = setTimeout(() => render(items), 500);
        };
        reload();
    }

    document.getElementById("overview-nav").hidden = false;
    selectView(true);
    reposButton.focus();
}

document.addEventListener("DOMContentLoaded", function () {
    const form = document.getElementById("sign-in-form");
    const tokenField = document.getElementById("github-token");
    const button = document.getElementById("connect-button");
    const status = document.getElementById("sign-in-status");

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (button.disabled) {
            return;
        }

        const token = tokenField.value.trim();
        button.disabled = true;
        status.textContent = "Connecting to GitHub…";

        let response;
        try {
            response = await githubRequest("/user", token);
        } catch {
            status.textContent = "Could not reach GitHub. Check your connection and try again.";
            button.disabled = false;
            return;
        }

        if (!response.ok) {
            status.textContent = response.status === 401
                ? "GitHub rejected the personal access token. Check whether it is valid and try again."
                : "GitHub could not validate the personal access token. Try again.";
            button.disabled = false;
            return;
        }

        tokenField.value = "";
        form.remove();
        showOverview(token);
    });
});
