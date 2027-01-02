# GitHub Repo Overview

**[twyleg.github.io/github_repo_overview](https://twyleg.github.io/github_repo_overview)**

Find repositories across your GitHub account and organizations in a single searchable list. Open a repository, check an invitation or start a new project from a template without switching organization contexts.

![Repository overview in light mode with synthetic data](docs/img/png/repositories.png)

[Dark mode](docs/img/png/dark.png) · [Mobile overview](docs/img/png/mobile.png) · [Sign-in screen](docs/img/png/login.png) · [Before and after](docs/interface.md)

## Authentication and permissions

Enter your GitHub username and a GitHub personal access token (PAT), then select **Connect** or press Enter. Never enter your GitHub password. Firefox can save and autofill the login and optionally sync it between devices. Each page reload or new tab still requires an explicit sign-in.

The app validates the PAT with `GET /user` on every sign-in. The returned numeric account ID identifies the cache owner. The username field helps your password manager match logins. A rejected token opens no cache. A 401 during use closes the overview and prompts you to reconnect.

### Choosing PAT permissions

Grant access only to the owners and repositories you use. Browsing works independently of the write operations. GitHub can deny an individual action even when sign-in succeeds.

#### Classic PATs

| Operation | Scope |
| --- | --- |
| Browse repositories and read their settings and files | `public_repo` for public repositories or `repo` for private access |
| List organizations and read private membership | `read:org` |
| Generate from a template, update settings, read or write classic protection and rulesets, invite a collaborator | `public_repo` for public repositories or `repo` for private access, plus the required repository role |
| List and respond to incoming repository invitations | `repo:invite` for invitation-only access or the broader `repo` scope if already needed |

See GitHub's [classic scopes](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps) and [template generation requirements](https://docs.github.com/en/rest/repos/repos#create-a-repository-using-a-template). Invitation-only access may leave Repos unable to read the accepted repository.

#### Fine-grained PATs

| Operation | GitHub permissions |
| --- | --- |
| Browse repositories and read basic [configuration](https://docs.github.com/en/rest/repos/repos#get-a-repository) | Metadata read. Some settings require administrative access to see. |
| [List organizations](https://docs.github.com/en/rest/orgs/orgs#list-organizations-for-the-authenticated-user) | GitHub documents an empty list for this endpoint with fine-grained PATs. The organization picker relies on that list. |
| [Generate from a template](https://docs.github.com/en/rest/repos/repos#create-a-repository-using-a-template), read branches and verify files | Contents read and either Administration write or Repository creation write. The full workflow uses Administration write. |
| [Update settings](https://docs.github.com/en/rest/repos/repos#update-a-repository) and [rename the default branch](https://docs.github.com/en/rest/branches/branches#rename-a-branch) if needed | Administration write for settings and Contents write for renaming |
| [Classic protection](https://docs.github.com/en/rest/branches/branch-protection) | Administration read to inspect and write to create. The GraphQL operations also depend on the caller's repository role. |
| [Repository rulesets](https://docs.github.com/en/rest/repos/rules) | Metadata read or Rulesets read for details. GitHub only returns bypass actors to callers with write access to the ruleset. Administration write to create. |
| [Invite a collaborator](https://docs.github.com/en/rest/collaborators/collaborators#add-a-repository-collaborator) | Administration write |
| [Incoming repository invitations](https://docs.github.com/en/rest/collaborators/invitations#list-repository-invitations-for-the-authenticated-user) | GitHub lists Administration read for listing and Administration write for accepting or declining. |

A fine-grained token is tied to one resource owner. A token restricted to selected repositories may exclude newly generated repositories. Check that the token can read the template, administer the destination and access any private repositories you accept. Cross-owner requests and outside collaborators can run into [fine-grained token limitations](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens). A token cannot elevate the account's role.

## Using the overview

The header stays visible while you scroll. **Repos** lists accessible repositories, **Orgs** links to each organization's repositories on GitHub, and **Invitations** shows incoming invitations. Each view keeps its own search. **Create repository** appears as **+** on narrow screens.

### Search and navigation

On desktop, sign-in puts the cursor in repository search. Type any part of an owner or repository name, including `owner/name`. Search ignores case and includes all loaded rows, even those below the visible list. Open a row directly or use your browser's usual shortcuts to open it in a new tab. Hover over the last push time for the exact date and time.

| Shortcut | Action |
| --- | --- |
| `/` | Focus search outside an input. Within search you can still type a slash. |
| `Ctrl+K` or `Cmd+K` | Focus search and select the query when the browser allows it. |
| `Escape` | Dismiss the active menu or dialog, collapse focused sync details, or clear the current search. |
| `Enter` | Submit sign-in or create a repository from the name field. |

**Include archived** loads a separate list on demand and adds an **Archived** badge to its links. Unchecking the box immediately hides those rows and pauses further archive requests. Checking it again preserves the filter and resumes any unfinished download. Each session starts unchecked.

### Synchronization

**Refresh** updates the selected view, including archives when enabled in Repos. Expand the **Updated** or **Updating** line for exact timestamps, freshness, active and archived counts, and GraphQL cost and remaining points when available. Background refreshes leave the last complete list searchable. If a refresh fails, use **Retry** after any indicated rate limit. An explicit permission denial hides the affected dataset until a successful refresh.

### Account menu

Select the avatar at the top right to see the authenticated username and open the GitHub profile.

- **Appearance** offers Light, Dark and System. System follows changes to the device theme. The browser remembers the choice locally when storage is available.
- **Clear local cache** asks before removing all of this app's stored lists on this browser origin, including other accounts and old tokens. It cancels pending updates and leaves completed lists in memory. Refresh to save new snapshots. Sign-in and saved passwords are unaffected.
- **Disconnect** cancels outstanding requests, clears the current session and returns to sign-in. Encrypted snapshots and password-manager entries stay in place. Finish any creation work first. Disconnecting cannot undo operations GitHub has already completed.

## Create a repository

Select **Create repository**, type a name and press Enter. The preview shows the destination. Escape closes the dialog. The default destination is your authenticated account and visibility starts at **Private**, even for a public template. Public creation requires selecting **Public**. Add a description or select **Add twyleg-agent as a collaborator with write access** if needed.

![Repository creation form with the default private visibility](docs/img/png/create-repository.png)

**Advanced settings** shows the template and lets you select a loaded organization or turn off either copy step. The app checks organization creation rights with GitHub before generation. Organization policy can still prohibit a particular visibility. Edit `repositoryCreationConfig` in [js/config.js](js/config.js) to change the template, defaults or collaborator. The UI offers one template at a time.

The app reads [twyleg/template_project_blank](https://github.com/twyleg/template_project_blank) afresh for every creation. GitHub generates an independent repository from the default branch, including `.github/CODEOWNERS`, without the template's history. The app waits for the initial commit, renames the branch if needed and checks the template file paths and blob hashes.

- **Settings** copies the available issue, wiki, project and discussion switches, merge methods, auto-merge, branch updates, automatic head deletion, default merge and squash titles and messages, and web commit sign-off. The template's identity, visibility, archive and template flags, collaborators, secrets, keys and hooks are excluded.
- **Protection** copies [classic rules](https://docs.github.com/en/graphql/reference/branches) by pattern, including reviews, status checks and associated apps, deployments, signatures, history, administrator enforcement, push and bypass restrictions, deletion, force pushes and branch locks. Direct repository rulesets retain targets, enforcement, conditions, rules and bypass actors. Inherited rulesets remain with the organization or enterprise. Actor IDs must work on the destination. Unreadable bypass lists, unresolved actors or a truncated file tree stop the operation. The app does not create teams, install apps or provision external checks.
- **Collaborator** is off by default. After verification, the app checks existing access and pending invitations. It requests write access only, using the personal repository's collaborator role or `push` in an organization. It skips the owner and checks the resulting access or pending invitation. The invited user decides whether to accept.

### Recovery

**Run in background** leaves the operation running in the current tab. Reopen the dialog from the navigation bar to see progress. After generation, the new repository is added to Repos even if later steps fail. **Open repository** opens GitHub. **Create another** starts a fresh form and discards the current retry state.

A failed preflight creates nothing. If generation has an unknown outcome, check GitHub before starting again. The app never adopts a same-name repository after a lost response. If GitHub confirmed generation, **Retry** checks the stored repository IDs and resumes incomplete configuration in this session. Matching rules and pending invitations are reused. Resolve conflicting rules on GitHub before retrying. Reloading or signing out discards progress. Finish any remaining configuration on GitHub in that case.

[Protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) and [rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets) on private repositories can require a paid plan. A failure leaves the repository in place at its selected visibility. Requested protection must pass verification before an invitation is sent. If only the overview update fails, refresh Repos.

## Invitations

The **Invitations** badge counts incoming repository invitations across all pages. The list shows the newest first. Search locally by repository, owner, inviter or description. **Accept** and **Decline** act immediately on a single row. An accepted repository is fetched individually and added to Repos without changing your filter. If that lookup fails, refresh Repos without repeating the invitation action.

![Pending repository invitations with example data](docs/img/png/invitations.png)

The inbox loads in the background at sign-in. Opening it or returning to the tab checks freshness against `invitationConfig.maxAgeMs` (one minute). **Refresh** checks immediately. A failed refresh keeps previous rows and shows **!** for an unknown count. Invitations are held in memory only. Organization and team membership invitations are outside this inbox.

## How it works

The site runs directly from static files with ES modules. No backend or build step is required.

1. `js/main.js` starts a session after REST validation. Both API clients use the same in-memory bearer token. Requests omit cookies, reject redirects and bypass HTTP caching.
2. `js/api/graphql.js` pages through [`viewer.repositories`](https://docs.github.com/en/graphql/reference/users#user) in groups of up to 100. The query passes `isArchived` as a variable. It requests owner, collaborator and organization-member affiliations, including team access, without filtering out forks or any visibility. `js/api/rest.js` follows validated GitHub pagination links for organizations. Both adapters retain only the fields used by the app's data model.
3. `js/synchronization.js` checks each dataset independently at sign-in, view selection or archive inclusion. Active repositories and organizations start together. Fresh records skip list requests. Stale records display while new pages download. Without a usable record, rows appear page by page. Only a successful final page can replace a snapshot, including with an empty list. Partial GraphQL responses and broken pagination leave the last complete snapshot intact.
4. `js/view.js` filters locally, sorts by full name and adds rows in batches as you scroll. Stable IDs identify renamed and transferred repositories. When completed snapshots disagree about an ID, the newer snapshot wins. A change to a repository in a dataset that has not refreshed yet may only become visible on its next refresh.

Confirmed additions update complete encrypted repository snapshots without extending their freshness. In-flight repository downloads merge additions before replacing the list.

Change freshness durations in milliseconds, individual schema versions and the 100 ms search delay in [js/config.js](js/config.js).

| Dataset | Fresh for | First requested |
| --- | ---: | --- |
| Active repositories | 1 hour | After authentication |
| Archived repositories | 24 hours | When checked |
| Organizations | 24 hours | After authentication |

### Local data and security limits

`js/cache/` stores separate encrypted IndexedDB snapshots with counts and successful sync times. Web Crypto derives opaque lookup keys and non-extractable AES-256-GCM keys from the PAT using domain-separated HKDF-SHA-256. Each encryption has a random salt and IV. Authenticated data binds the account, dataset and schema version. IndexedDB transactions check refresh tickets so an older download cannot overwrite a newer refresh or undo a clear.

The app never saves the PAT or encryption keys. A different account or rotated PAT starts with its own cache, leaving old entries inaccessible until cleared or the original credentials are used again. Corrupt or incompatible records trigger a new download. The overview still works in memory if IndexedDB or Web Crypto is unavailable.

Encryption protects stored contents. Record sizes and the presence of cache entries remain observable. Malicious JavaScript running during an authenticated session could read displayed data or use the PAT. Anyone with the PAT and stored data could derive the keys. GitHub validates the token at login, but cached lists may reflect earlier permissions until the next successful synchronization. Refresh after permission changes and clear local data on shared machines.

## Run locally and test

Serve the checkout over HTTPS or localhost for Web Crypto. For example, run `python3 -m http.server` and open [localhost:8000](http://localhost:8000/). Use a current browser with ES modules, IndexedDB and Web Crypto, including Firefox or Chromium. GitHub Pages serves the same static files.

Run `npm test` with Node.js 22 or newer. These tests use built-in Node APIs, dummy credentials and mock responses. For optional browser checks, install Playwright locally and run the following from the checkout.

    npm install --no-save --package-lock=false playwright bootstrap@5.3.2
    npx playwright install firefox chromium
    export BOOTSTRAP_CSS=node_modules/bootstrap/dist/css/bootstrap.min.css
    node tests/browser.mjs
    node tests/visual.mjs

The browser suite uses temporary profiles, intercepts network requests and exercises real Web Crypto and IndexedDB across restarts. The integration suite checks login, shortcuts, account controls, creation, inbox actions, disconnect and the encrypted cache across reloads. It stubs external styles if `BOOTSTRAP_CSS` is unset. The visual suite requires real Bootstrap CSS and verifies both stylesheets, viewport overflow, incremental rendering and filtering of 5,000 synthetic repositories, error recovery and background creation. Set `SCREENSHOTS` to an output directory to capture the Chromium views with `node tests/visual.mjs`. No real GitHub repositories or invitations are used. Verify password-manager saving and autofill interactively in Firefox.

The repository query was validated against GitHub's [public GraphQL schema](https://docs.github.com/en/graphql/overview/public-schema). Mocked tests compare the combined IDs with representative REST fixtures. Live account coverage remains unverified. To check a specific PAT, compare the union of both GraphQL ID sets with `node_id` from all pages of `GET /user/repos` for the same credentials, including private team and outside-collaborator repositories. The app has no REST repository fallback.

## Performance

A comparison before the interface redesign used headless Firefox 162.0.1 on Linux (Intel i7-6700HQ), Bootstrap 5.3.2 and synthetic data for 400 active and 600 archived repositories. The mock added 30 ms per repository response. Times below are medians of three runs, measured at animation frames starting with the successful authentication response or the checkbox change. The previous loader came from `1043015`. These numbers describe the fixture and machine. Actual GitHub latency, payloads and costs will vary.

| Measurement | Previous REST | GraphQL, cold | GraphQL, fresh cache |
| --- | ---: | ---: | ---: |
| First repository in the DOM | 419 ms | 79 ms | 24 ms |
| Complete active list searchable | 420 ms | 196 ms | 24 ms |
| Include archived repositories | Already included | 287 ms | 34 ms |
| Search 1,000 names including debounce | 528 ms | 116 ms | 110 ms |
| Initial repository response bodies | 366,082 B | 141,732 B | 0 B |
| Additional archive response bodies | 0 B | 212,328 B | 0 B |

Sizes use uncompressed ASCII fixture JSON excluding headers and avatars. The REST fixture includes only comparable fields, so it understates full REST traffic. A separate 5,000-active-repository run took 119 ms to filter to one result including debounce. For 400 active records the ciphertext was 133,444 bytes before IndexedDB overhead. Encryption averaged 2.68 ms and decryption 1.42 ms across 50 operations each including key derivation and JSON conversion.

Expected repository request counts with pages of 100 exclude authentication and organizations. The cold and cached login and archive counts also matched the mock runs. REST previously requested an extra empty page at exact multiples of 100.

| Operation | Previous REST | GraphQL |
| --- | ---: | ---: |
| First login | 11 | 4 |
| Fresh login | 11 | 0 |
| Refresh active only | 11 | 4 |
| First archive inclusion | 0 | 6 |
| Fresh archive inclusion | 0 | 0 |
| Refresh both | 11 | 10 |

The fixture assumes one point per page based on [GitHub's cost estimate](https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api#predicting-the-point-value-of-a-query), or four points for active repositories and six more for archives. The app reads actual cost, remaining points and reset time from GitHub at runtime.
