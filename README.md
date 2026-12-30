# Github Repo Overview

**[twyleg.github.io/github_repo_overview](https://twyleg.github.io/github_repo_overview)**

I noticed that GitHub often misses repositories when I use the quick search on the left sidebar.

I also work on various different organizations and the GitHub search wants me to switch Orgs before I can search for a particular repo. It's only a few clicks but it annoys me in my day to day work.

There might be a better search function already existing (on the GitHub page itself or somewhere else) but I was looking for a use case for bootstrap anyway so I decided to write a little repo overview myself.

![screenshot static](docs/img/png/screenshot_0.png)

In action:

![screenshot animated](docs/img/gif/example.gif)

## Authentication

Enter your GitHub username and a GitHub personal access token (PAT), then select **Connect** or press Enter. Always use a PAT in the token field. For a classic PAT, the `repo` scope grants access to private repositories.

Firefox can save and autofill the username and PAT for this site. If you have enabled password syncing in Firefox, the saved login can sync to your other devices. Each page refresh or new tab still requires you to select **Connect** or press Enter.

The app validates the PAT with the [GitHub REST API](https://docs.github.com/en/rest?apiVersion=2022-11-28) and keeps it in memory for the current page. You can use **Reload** in either view during that session.

## Run locally

Since the project is a static web application, run your favourite webserver to provide the project locally. For example:

    cd github_repo_overview/
    python -m http.server --directory ./
