# AGENTS.md — Mélodie

Instructions for any coding agent working in this repository. `CLAUDE.md` is a symbolic link
to this file: there is one contract, not two that drift apart.

## Project overview

Mélodie is a music product in one repository, written in Rust, with one version for all its parts. Read
[docs/product.md](docs/product.md) first: what it is becoming, and what it refuses.

**Today** (1.x) it is a player for a Navidrome server (Subsonic / OpenSubsonic API) on Linux (Wayland):

- **A local copy of the library** (SQLite) makes search instant and feeds the mixes. It is
  synchronised in the background; a failed full copy keeps the previous one.
- **A daemon** plays: libmpv for the sound, MPRIS for the desktop, a Unix socket for control,
  plays reported to the server (scrobble), skips remembered. It starts on the first `play` and
  quits after ten minutes without music. It is the only process that makes sound.
- **The command line** (`melodie …`) drives everything: login, sync, search, play, queue,
  controls, likes, playlists, mixes. Its `--json` outputs are a contract read by a desktop
  launcher and a voice assistant.
- **The mixes** are computed locally, following Symfonium's method. There is no radio, on purpose.
- **The window** is one more client of the same daemon and the same local copy: closing it never
  stops the music.

**It is gaining** its own server, a web application and an Android one: that product is version 2, one
minor per milestone. The desktop application of 2.0 to 2.6 still plays from its Subsonic server; it joins
Mélodie's server in 2.7.

| Page | What it settles |
|---|---|
| [docs/product.md](docs/product.md) | what Mélodie is, its parts, what it does not do |
| [docs/server-protocol.md](docs/server-protocol.md) | the contract between the server and its clients |
| [docs/server-install.md](docs/server-install.md) | how the server is installed; CI follows it line by line |
| [docs/design-system.md](docs/design-system.md) | the look, the components, motion, on the three surfaces |
| [docs/reference.md](docs/reference.md), [docs/events.md](docs/events.md) | the command line, the socket and its events |
| the branch `design/web-prototype` | the accepted look of the web pages; frozen, never deleted |
| the branch `design/android-prototype` | the accepted look of the Android application; frozen, never deleted |
| the branch `design/window-prototype` | the accepted look of the window; frozen, never deleted |
| the branch `design/logo` | the accepted logo and its movement; frozen, never deleted |

If a page and an issue disagree, the issue wins, and its pull request corrects the page.

The maintainer's desktop integration (launcher entries, the player card, keys) lives in its own
repository; nothing of it lives here.

### Where things live

| Folder | What | Crate |
|---|---|---|
| `core/` | the local copy, sync, search, mixes, playlists, the socket's messages; shared by every application | `melodie-core` |
| `desktop/player/` | the daemon and the command line, the program `melodie` | `melodie-desktop-player` |
| `desktop/window/` | the window (GPUI) | `melodie-desktop` |
| `web/` | the web application (Solid, Vite, Tailwind), and the page that shows its components | |
| `android/` | a trial: the core called from Kotlin ([docs/android-trial.md](docs/android-trial.md)); its crate is built when it is named, never by a bare `cargo build` | `melodie-android` |
| `server/` | the server: one module per part in `server/src/parts/`, with its routes and its migrations; `openapi.json` is generated | `melodie-server` |
| `Dockerfile`, `deploy/` | the server's image, the compose file that starts it, their checks | |
| `design/` | the values of the look, and the script that writes them for each surface | |
| `docs/` | the pages above | |
| `tools/`, `dist/`, `.github/` | checks, packaging, install, CI | |

To come, with its issue: `protocol/`.

## Commands

```
cargo build                             # the desktop; the server is always named, here and below
npm ci --ignore-scripts                 # once: the tests of the beta's version run semantic-release
cargo test
cargo test -p melodie-server            # needs initdb and postgres, starts its own
cargo clippy --all-targets -- -D warnings
cargo clippy -p melodie-server --all-targets -- -D warnings
UPDATE_OPENAPI=1 cargo test -p melodie-server --test http openapi   # writes server/openapi.json
cargo fmt --check
node design/tokens.mjs                  # after a change of design/tokens.json: writes web/src/tokens.css and theme.css
npm ci --ignore-scripts --prefix web    # once, then in web/: npm run values, types, build, test
npm run client --prefix web             # after a change of server/openapi.json: writes web/src/client
tools/commit-message.sh --range origin/dev..HEAD
git config core.hooksPath .githooks     # once per clone: the commit-msg and pre-commit hooks
```

## Principles

### 1. Think before coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them; don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If the code and the issue disagree, the issue wins; if the issue is wrong, say so instead of
  quietly deviating.

### 2. Simplicity first

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what the task asks. No abstractions for single-use code.
- No configurability that was not requested.
- No error handling for impossible scenarios. If 200 lines could be 50, rewrite.

### 3. Surgical changes

**Touch only what you must. Clean up only your own mess.**

- Don't "improve" adjacent code, comments or formatting. Don't refactor what isn't broken.
- Match existing style. If you notice unrelated dead code, mention it, don't delete it.
- Every changed line must trace directly to the task.

### 4. The failing test first

**Define success criteria. Loop until verified.**

- Write the test that fails first, see it fail **on its own check** (a push of the test alone shows it
  in CI), then make it pass.
- "Fix the bug" → a test that reproduces it, then the fix.
- Every scenario of the issue gets a test named after it. A scenario without a test is a
  defect, not a TODO.

## Code style

- Rust 2024, `cargo fmt`, `cargo clippy -- -D warnings` clean.
- Code, identifiers, comments, docs, issues and commits are in English. The code brought over
  from the maintainer's desktop repository has French comments and messages: translate what you
  touch, not the rest.
- No tokio (the server alone is allowed it), no libdbus: D-Bus and the Secret Service go through `zbus` (pure Rust).
- A comment says why, not what.
- **A screen is built from the design system's components and its tokens**, never from values written
  in the screen. What is missing is added to the design system, see `docs/design-system.md`.
- Every new screen is in French and in English.

## Secrets (non-negotiable)

- The password exists only inside `login`, long enough to compute the Subsonic token: no
  structure, file or log keeps it. The token and the salt live only in the keyring (Secret
  Service) and in the request URL; never in a message, a `Display`, a `Debug`, a panic or an
  output.
- Never print a `ureq` error as is (it holds the URL): go through `ApiError`.
- A stream URL (token included) exists only in `api::SecretUrl` (`Display` and `Debug` masked)
  and in mpv: never in a log, MPRIS or a socket answer.
- Never look for credentials outside `login` (no reading of other applications' configuration).

## Connection states

- Three states, always told apart: `no-login`, `auth-refused` (Subsonic codes 40 to 44, handled
  like `no-login`), `unreachable` (never ask to log in again). No silent error.
- In `--json`, a failure state gives a single launcher entry and exit code 0.
- `search` touches neither the network nor the keyring when the local copy exists (target:
  under 30 ms).

## Testing

- **Tests never touch the real server, real sound, the real session bus, the real keyring or
  the real configuration.** They talk to the fake local server (`fake`), play with the null
  audio output, run their own private `dbus-daemon`, and use temporary folders.
- For a manual try, use `dbus-run-session -- <command>` and a temporary configuration; stop
  every test daemon you started.
- The test-only environment variables (fake keyring file, MPRIS name, idle delay, audio output)
  are documented in `docs/reference.md` and used by tests only.
- What only a real machine can show (sound, the desktop's player card, smoothness of a long
  list) is checked by hand and reported in the pull request.
- A test that fails only under load is rerun alone before the failure is called real.

## How the work is organised

| Who | What |
|---|---|
| The maintainer | decides what is built, tries each version, says yes to each release |
| The lead agent | turns the maintainer's decisions into issues, launches the developing agents, checks and merges their pull requests, keeps the tracker honest, and never hides a failure |
| Developing agents | implement one issue each: the failing test first, then the code, the verification and a pull request; they never merge |
| CI | `verify`, `commit-messages` and `shape` on every pull request |

**A pull request into `dev` builds only the parts it touches**, and what depends on them; a push builds
everything, and so does a path no rule names. A part is `.github/parts/<part>.paths` (the paths that touch
it) and `.github/workflows/<part>.yml` (its checks); `ci.yml` has a place for each part to come, a job and
a line in the `needs` of `verify`. A crate no part tests makes `verify` red.

**Known flaws**: a pull request that changes a lockfile is red when a dependency has one, or a licence
`AGPL-3.0-only` cannot take (`.github/dependencies/`); nothing else runs that check. Each week `dev` is looked at, and
what is found goes to one issue in `Feedback`. A flaw is accepted for a time in `deny.toml`, or in
the `osv-scanner.toml` beside the JavaScript lockfile, with its reason and an end date.

### The tracker

- **Issues are the tickets, and a ticket stands alone**, in English, with no local path: the what,
  the where, the "how to verify" (each line with its test or its proof), what it waits for and the
  base branch. If one is missing, ask rather than guess.
- **One issue = one behaviour = one readable pull request.** What is supposed and not proven is
  written as such. A product decision is taken before the issue starts, not inside it.
- **One milestone per version**, `vX.Y - Title`, one novelty each. Its description says what the
  maintainer must be able to do for it to be accepted. `Feedback` has no version and never closes: it holds the
  maintainer's remarks and the bugs, each shipped with the next release.
- Every issue has its milestone, a `type:*` and an `area:*` label from its creation. `Waits on` names the
  issues that come first.
- **`dev` is the integration branch** and the default branch: a branch starts from
  `origin/dev` and its pull request targets it. `main` holds released versions.

## Git and pull requests (non-negotiable)

- **Never commit, merge, rebase, push or force-push on `main`, `dev` or a `stable/*` line directly.** If you are
  on one of these branches, create a branch first (`feat/<n>-<topic>`, `fix/<n>-<topic>`). The
  `pre-commit` hook refuses it.
- **Open the pull request as a draft early**: CI is where the code is compiled. A pull request in
  conflict has no CI: take `dev` again.
- Never rewrite published history. No `--no-verify`.
- One commit = one intent. No `wip` commits. Don't mix formatting and logic in one commit.
- Commits use the Git user configured on the machine.
- The subject is `<type>(<scope>): <subject>`: the **scope is required**, the subject is 72
  characters at most (the ` (#n)` of the squash included, for a title), starts lowercase, has no final period, and the type is one of feat, fix,
  refactor, test, docs, chore, build, ci, perf. `tools/commit-message.sh` is the judge (the
  `commit-msg` hook and CI run it).
- **No `Co-Authored-By` trailer and no mention of an agent** in a commit, an issue or a pull request.
- Scopes: `proto`, `server`, `web`, `android`, `design`, `library`, `api`, `sync`, `search`, `mix`,
  `playlists`, `daemon`, `cli`, `migrate`, `desktop`, `repo`, `ci`.
- **Pull requests are merged by squash only.** The title is a plain Angular subject. The
  description is written in the first person as the maintainer, holds the proofs, and ends with
  `Closes #<n>`. Never write that word before the number of an issue the pull request does not finish.
  One is merged at a time, on a green CI that ran on the current `dev`.
  The one exception is the release: `dev` into `main` is merged with a **merge commit**, by the
  maintainer (see "Releases").

## Releases

Nobody edits a version: `Cargo.toml` stays at `0.0.0` and the version comes from what was merged.

- **A release** is made by merging `dev` into `main`, with the **"Create a merge commit"**
  button (never a squash, which would hide the subjects semantic-release reads). That needs the
  repository setting `allow_merge_commit`, which the maintainer turns on together with two
  rulesets: squash only into `dev`, merge commit only into `main`. The pull request is titled
  `chore(repo): release` (a `chore` needs no `Closes #n`). `release.yml` runs on `main`:
  semantic-release reads the Angular subjects the merge brings and tags `vX.Y.Z` with its notes
  (`feat` moves the minor, `fix` and `perf` the patch, a breaking change the major: a
  `BREAKING CHANGE:` footer in the squash body is what moves it, a `!` in the subject is not read, and
  the check refuses it).
  `v0.0.0` was pushed by hand once, on the base commit, so that semantic-release had a tag to
  start from: the run's token cannot create a ref on a commit that holds workflow files. A
  release now follows from the last tag.
  Then the job `build` builds the tag with `MELODIE_VERSION` and attaches
  `melodie-<version>-linux-x86_64.tar.gz` and its `.sha256` to the release.
- **A beta** (`vX.Y.Z-beta.N`, a pre-release) is published by `beta.yml` at every push to `dev`:
  the version semantic-release would release if `dev` were merged into `main` now, numbered by the run
  (`tools/beta-version.sh`); the patch after the last release when it would release nothing. Only the
  newest exists.
- **The server's image**, `ghcr.io/kristenjestin/melodie-server`, comes after the desktop in both, with the same
  version (`image.yml`): its failure never holds a beta or a release of the desktop. It is checked, pushed, pulled
  without an account and started; only then does `beta` or `latest` move to it. The images of past betas stay.
- **After `2.0.0`, one minor per milestone** (2.1, 2.2…), from its `feat` commits. A released version is
  never replaced: its tag, its notes and its files stay.
- **An old version is corrected on its own line**, `stable/X.Y`, made only when a fix must reach it:
  - The maintainer makes `stable/1.0` from the tag `v1.0.1`, protected like `dev` (squash only, the same
    required checks). A line made from a version older than 2.0.0 first receives, by a `ci(repo)` pull
    request, today's `.releaserc.json`, `tools/branch-guard.sh` and the workflow `release.yml` without its
    job `image` (1.x has no server, and a job that calls a missing file stops the whole workflow), and the
    `ci.yml` of the commit `b71fac8`, the last to build whole, which the folders of 1.x need: GitHub and
    semantic-release read those of the line.
  - A fix is a pull request into the line. Its merge runs `release.yml`, which publishes `v1.0.2`, never
    marked latest and unknown to what `dev` computes. Only `fix` and `perf` go there: semantic-release
    refuses a `feat`.
  - It also refuses any release on a line while `main` has released nothing newer: `stable/1.0` can publish
    once `2.0.0` is out.
- The programs report it with `--version`; a build without `MELODIE_VERSION` says `0.0.0-dev`.
- The archive holds `melodie`, `melodie-desktop` and `install.sh` (`tools/package.sh` makes it,
  `dist/install.sh` is the script). The only secret is the run's `GITHUB_TOKEN`; nothing the
  pipeline does writes a commit. `package.json` and its lockfile only pin semantic-release.
- The system libraries to build are listed once, in `tools/install-build-libraries.sh`: the
  workflows of the player and of the window and the two release workflows call it. A job installs Ubuntu
  packages with `.github/packages/install.sh` only, which leaves a mirror that is too slow.
- `commit-messages` does not check the commits of a release (a pull request into `main`, or a push
  to `main`): they were judged as pull requests, and the squash added ` (#n)` to their subjects.
  The title of the release pull request is still checked. Nor does it check the creation of a stable
  line, which starts on such commits.

## Security and privacy

- **This repository is public: no personal data, ever**, in a file, a commit, an issue, a pull request,
  a comment, a branch name or a capture. That means no name, e-mail address, machine, network address,
  local path, library content, listening history, habit or personal device.
  - Write "a real phone", "a real car", "a real server", never "the maintainer's phone".
  - Examples and captures show invented data only.
  - The author and the committer of a commit use GitHub's noreply address, never a real one.
  - Check all of it before each publication and before each merge; look at a capture before it is
    published.
- **Push only your own branch, by its name**: no `git push --tags`, `--all` or `--mirror`, and never a
  branch, a commit or a tag that `origin` no longer has.
- Secrets are never printed, logged or committed.
- Nothing is published outside the pull request: no gist, no upload, no paste service.
- **A permission denial is never worked around**: do what remains, say what was refused.

## Working on a machine

- The machine is the maintainer's own, in use while you work, and **music may be playing**.
  Never stop, restart, signal or replace their running player, never use its socket or its
  MPRIS name, never touch their configuration, local copy or keyring entry. Run your own
  instance with a temporary configuration, runtime folder and MPRIS name.
- Never play sound on the real output unless the issue asks for a listening check and the
  maintainer agreed.
- **Nothing is compiled on the maintainer's machine**: push, CI builds, tests and captures. No
  stress runs, no emulator, no container left running.
- **Never open a window on the maintainer's screens.** A capture of the window is made in a nested
  headless compositor, a capture of a page in a headless browser, with invented data.
- Never send requests to a real server from tests; a manual check against one is read
  only unless the issue says otherwise.
- Worktrees, logs and every other scratch file live outside the clone. After the merge, an agent
  deletes its branch and its temporary files.
- Before removing a worktree, check it holds no uncommitted change and no unpushed commit
  (`git log HEAD --not --remotes`).

## GitHub gotchas

- Prefer REST (`gh api repos/…`) to GraphQL, which gets rate-limited.
- A body holding backticks or apostrophes is written to a file and passed with `--body-file`.

## When done

CI runs `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` and `cargo test`, and the checks
of the parts touched. Wait for it to be green, do the manual checks the issue asks for, and report
the real output. If something fails, say so; don't claim green.
