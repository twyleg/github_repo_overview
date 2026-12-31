# Github Repo Overview

**[twyleg.github.io/github_repo_overview](https://twyleg.github.io/github_repo_overview)**

I noticed that GitHub often misses repositories when I use the quick search on the left sidebar.

I also work on various different organizations and the GitHub search wants me to switch Orgs before I can search for a particular repo. It's only a few clicks but it annoys me in my day to day work.

There might be a better search function already existing (on the GitHub page itself or somewhere else) but I was looking for a use case for bootstrap anyway so I decided to write a little repo overview myself.

![screenshot static](docs/img/png/screenshot_0.png)

Earlier version in action

![screenshot animated](docs/img/gif/example.gif)

## Authentication and permissions

Enter your GitHub username and a GitHub personal access token (PAT), then select **Connect** or press Enter. Never enter your GitHub password. Firefox can save and autofill the login and optionally sync it between devices. Each page reload or new tab still requires an explicit sign-in.

The app validates the PAT with `GET /user` on every sign-in. The returned numeric account ID identifies the cache owner. The username field helps your password manager match logins. A rejected token opens no cache. A 401 during use closes the overview and prompts you to reconnect.

- For a classic PAT, use `public_repo` for public repositories or `repo` for private access. Include `read:org` for organization memberships. See [GraphQL authentication](https://docs.github.com/en/graphql/guides/forming-calls-with-graphql) and [organization permissions](https://docs.github.com/en/rest/orgs/orgs#list-organizations-for-the-authenticated-user).
- For a fine-grained PAT, choose the correct resource owner and repositories with metadata read access. GitHub [limits access across owners and for outside collaborators](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens). GitHub also documents that [`GET /user/orgs` returns an empty list for fine-grained tokens](https://docs.github.com/en/rest/orgs/orgs#list-organizations-for-the-authenticated-user).
- Organization policy, token approval and SSO can further restrict visibility. A valid login alone does not guarantee access to every repository.

## Using the overview

**Repos** starts with active repositories. Type part of an owner or repository name to filter locally, ignoring case. Search includes all loaded rows, even those below the visible list. **Include archived repositories** loads a separate list on demand and adds an **Archived** badge to its links. Unchecking the box immediately hides those rows and pauses further archive requests. Checking it again preserves the filter and resumes any unfinished download. Each page starts unchecked.

**Refresh** in Repos updates active repositories and, when included, archives. **Refresh** in Orgs updates only organizations. Each status line shows progress and the last successful update. Hover over a repository status line after a download for its query cost and remaining points. On a temporary failure the last complete list stays available. Use Refresh to retry after any indicated rate limit. An explicit permission denial hides the affected list until a successful refresh.

**Clear cache** asks before removing all of this app's stored lists on this browser origin, including other accounts and old tokens. It cancels pending updates and leaves completed lists in memory. Refresh to save new snapshots. Sign-in and saved passwords are unaffected.

## How it works

The site runs directly from static files with ES modules. No backend or build step is required.

1. `js/main.js` starts a session after REST validation. Both API clients use the same in-memory bearer token. Requests omit cookies, reject redirects and bypass HTTP caching.
2. `js/api/graphql.js` pages through [`viewer.repositories`](https://docs.github.com/en/graphql/reference/users#user) in groups of up to 100. The query passes `isArchived` as a variable. It requests owner, collaborator and organization-member affiliations, including team access, without filtering out forks or any visibility. `js/api/rest.js` follows validated GitHub pagination links for organizations. Both adapters retain only the fields used by the app's data model.
3. `js/synchronization.js` checks each dataset independently at sign-in, view selection or archive inclusion. Active repositories and organizations start together. Fresh records skip list requests. Stale records display while new pages download. Without a usable record, rows appear page by page. Only a successful final page can replace a snapshot, including with an empty list. Partial GraphQL responses and broken pagination leave the last complete snapshot intact.
4. `js/view.js` filters locally, sorts by full name and adds rows in batches as you scroll. Stable IDs identify renamed and transferred repositories. When completed snapshots disagree about an ID, the newer snapshot wins. A change to a repository in a dataset that has not refreshed yet may only become visible on its next refresh.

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

    npm install --no-save --package-lock=false playwright
    npx playwright install firefox chromium
    node tests/browser.mjs

The browser suite uses temporary profiles, intercepts network requests and exercises real Web Crypto and IndexedDB across restarts. External styles are stubbed unless `BOOTSTRAP_CSS` points to a local copy of the Bootstrap CSS version from index.html. It checks the form and Enter submission. Verify password-manager saving and autofill interactively in Firefox.

The repository query was validated against GitHub's [public GraphQL schema](https://docs.github.com/en/graphql/overview/public-schema). Mocked tests compare the combined IDs with representative REST fixtures. Live account coverage remains unverified. To check a specific PAT, compare the union of both GraphQL ID sets with `node_id` from all pages of `GET /user/repos` for the same credentials, including private team and outside-collaborator repositories. The app has no REST repository fallback.

## Performance

A local comparison used headless Firefox 162.0.1 on Linux (Intel i7-6700HQ), Bootstrap 5.3.2 and synthetic data for 400 active and 600 archived repositories. The mock added 30 ms per repository response. Times below are medians of three runs, measured at animation frames starting with the successful authentication response or the checkbox change. The previous loader came from `1043015`. These numbers describe the fixture and machine. Actual GitHub latency, payloads and costs will vary.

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
