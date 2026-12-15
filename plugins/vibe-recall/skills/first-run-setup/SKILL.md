---
name: first-run-setup
description: Internal skill invoked on first vibe-recall use when no config exists, or directly on "set up vibe-recall", "init vibe-recall". Captures estateRoot, githubAccounts, walls (none pre-seeded -- ask explicitly), and exclude, then writes config.json. Idempotent -- re-running refreshes stale values without touching the index.
---

# vibe-recall first-run-setup

0. If any engine command stops with the "dependency ajv is not installed"
   message, the install-time `npm ci` did not run. Run `npm ci --omit=dev` inside the
   plugin root (`${CLAUDE_PLUGIN_ROOT}`) once, confirm
   `node "${CLAUDE_PLUGIN_ROOT}/engine/cli.mjs" vitals --data-home "${CLAUDE_PLUGIN_DATA}"`
   prints `deps present yes`, then continue. Do not work around it by skipping validation.

   Next, on every run, look for a config an earlier version left behind:
   `<CLAUDE_CONFIG_DIR>/plugins/data/vibe-recall/config.json` when `CLAUDE_CONFIG_DIR` is
   set, otherwise `~/.claude/plugins/data/vibe-recall/config.json`. If the plugin data folder has
   no `config.json` and that file exists, read it and offer its values as the answers to
   step 1. Name every wall in it, and leave one out only if the user says to: a wall lost
   here is a tenant indexed on the next `:index`. When `CLAUDE_CONFIG_DIR` points somewhere
   other than `~/.claude`, do not read the `~/.claude` file. It may belong to another
   config home.

1. Gather (AskUserQuestion where not derivable from context):
   - `estateRoot` -- the directory containing the user's repos. Offer a sensible guess (the
     parent of the current repo, or the current directory if it already looks like an
     estate root) and confirm it rather than assuming silently.
   - `githubAccounts[]` -- GitHub account/org logins to enumerate for remote-only repos via
     `gh repo list`. Optional; an empty list means local-only indexing, stated once as not
     an error. **Warn before asking:** once an account is configured here, any repo whose
     GitHub org matches a configured wall is enforced and dropped from indexing --
     `engine/remote.mjs` checks the account name and the URL owner segment, not just
     individual repo names. Ask for walls (below) with that in mind, not as an afterthought.
   - `walls[]` -- tenant path prefixes that must never be indexed, never ranked, never named
     anywhere the index writes. **No wall ships pre-seeded** -- `engine/config.mjs`'s
     `DEFAULT_WALLS` starts empty, so this estate has zero protection until the user
     configures one here. Ask explicitly and explain what a wall is before asking for
     values: a neutral example is an employer's directory name (e.g. an estate laid out as
     `Projects/personal-app/` next to `Projects/<employer-name>/` would wall the latter).
     Anything written here is enforced absolutely -- there is no override flag anywhere in
     the plugin. (If `engine/config.mjs`'s `DEFAULT_WALLS` is ever re-seeded by a future
     release, the union at load time adds that seed on top of whatever the user configures
     here; it is a floor, never removable by user config, but there is no floor by default
     today -- the estate's protection is entirely what gets written in this step.)
   - `exclude[]` -- additional path segments to skip beyond the built-in underscore-prefix
     rule (`_scratch`, `_gitnexus-runner`, any `_*` directory).

   Do not ask for `authors` -- `engine/corpus.mjs`'s `discoverAuthors`, run as part of every
   `:index`, finds git identities that repeat across two or more estate repos and unions
   them with anything explicitly configured, so first-run setup has nothing useful to
   prompt for there yet. (`engine/config.mjs`'s own `authors` handling is narrower and does
   not do this: a single `git config` read on `estateRoot`, used only as a fallback when
   `authors` is empty in `config.json` -- not a cross-repo scan.) If a genuine repo of the
   user's later gets misclassified `foreign`, that is when `authors` gets edited by hand
   (see skills/vitals/SKILL.md).

2. Write the config to the plugin data folder as `config.json`
   (`${CLAUDE_PLUGIN_DATA}/config.json`), shaped to `schemas/config.schema.json`:
   `{ schemaVersion: 1, estateRoot, githubAccounts, walls, exclude }`. That is the folder
   every engine command line passes as `--data-home` and the one the prompt hook reads, so
   write it there and nowhere else. If the path above still reads as an unfilled `${...}`
   placeholder, this file was read from disk: use the data folder the `/vibe-recall` command
   text named. A config an earlier version left in `~/.claude/plugins/data/vibe-recall/` is
   still read as a fallback (the CLI says so); writing a fresh one here replaces it without
   touching the old file.

3. Validate before reporting success -- `engine/config.mjs` exports `validateConfig`. A
   config that fails schema validation does not get written; report the errors and ask
   again rather than writing something `loadConfig` would later throw on.

4. Re-running this skill overwrites only `config.json`. It never touches `cards.json` --
   refreshing the index after a config change is a separate, explicit `/vibe-recall:index`.
