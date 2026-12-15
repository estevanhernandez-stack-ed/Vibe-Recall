# Vibe Recall

**Have I already built something like this?**

Vibe Recall is a Claude Code plugin that indexes your own git repos and surfaces prior art while you spec a new feature. It ranks what you already built against a phrase or a spec file, and answers "no prior art" when there is none.

An index holds one shallow card per repo: symbol names, dependency names, entrypoint paths, and short claim strings from README and CLAUDE.md. A card never holds a file body. A card can suggest a hit. Only `/vibe-recall:brief` can make a claim about source, and it re-reads the file at the repo's current HEAD first. The plugin never writes code and never edits a repo it indexes.

A `UserPromptSubmit` hook shows a short banner from the index when your prompt shows build intent, such as "build a dashboard". It fails silent.

## Commands

| Command | What it does |
| --- | --- |
| `/vibe-recall` | Router. Reads config and index state, recommends one next command |
| `/vibe-recall:index` | Build or refresh the estate index |
| `/vibe-recall:sweep` | Mine the estate for prior art on a phrase or a spec file |
| `/vibe-recall:brief` | Verified brief on one prior-art hit, plus the vibe-taker handoff |
| `/vibe-recall:deepen` | Promote the top of the deepen queue to a real feature-level card |
| `/vibe-recall:vitals` | Index coverage, foreign repos, and truncation and secret-skip counts |

Tenant walls are refusals. You set them yourself on first use, nothing ships pre-seeded, and a path under a wall is never indexed or named.

## What is in this folder

- `commands/`: one entry point per command. Each loads its skill.
- `skills/`: the full instructions for each command, plus a shared guide, a router, and setup and logging skills.
- `engine/`: Node modules. `cli.mjs` runs the `index`, `sweep`, `queue`, `vitals` and `banner` subcommands. `hook.mjs` is the prompt hook's entry point. `corpus.mjs` walks the estate and enforces walls. `cards.mjs` builds cards and screens for secret shapes. `match.mjs` ranks cards, `queue.mjs` orders the deepen queue, `store.mjs` reads and writes cards, `config.mjs` loads config, `remote.mjs` lists remote-only repos, `banner.mjs` builds the banner, and `datahome.mjs` resolves the data folder.
- `hooks/`: `hooks.json`, which registers the prompt hook.
- `schemas/`: JSON schemas for cards, config and records.

## What it stores, and where

Cards and config live in one data folder, never inside an indexed repo: `cards.json` and `config.json` under the plugin data folder (`${CLAUDE_PLUGIN_DATA}`). A sweep that records hit counts, or a deepen, writes to the same folder. Details of the lookup order are in the repository README.

If you list GitHub accounts in your config, `index` runs `gh repo list` for each account to find repos that are not cloned locally. Without accounts, it makes no such call.

## Install

```text
/plugin marketplace add estevanhernandez-stack-ed/vibe-plugins
/plugin install vibe-recall@vibe-plugins
```

Then run `/vibe-recall`. First use runs setup: estate root, optional GitHub accounts, tenant walls, and extra excluded path segments.

## More

- [Repository README](https://github.com/estevanhernandez-stack-ed/Vibe-Recall#readme): invariants, real-estate validation, known limits, upgrade notes
- [CHANGELOG](https://github.com/estevanhernandez-stack-ed/Vibe-Recall/blob/main/CHANGELOG.md): release history
- [Vibe Plugins marketplace](https://github.com/estevanhernandez-stack-ed/vibe-plugins): the rest of the family

Built by [626Labs LLC](https://626labs.dev), Fort Worth, TX. MIT license.
