---
description: Build or refresh the estate index
---

Read skills/guide/SKILL.md for the invariants (walls, shapes-not-content), then run:

    node "${CLAUDE_PLUGIN_ROOT}/engine/cli.mjs" index --data-home "${CLAUDE_PLUGIN_DATA}"

exactly as written, from any directory: Claude Code has already filled in the plugin root and
the data folder. `--data-home` puts the index in the folder the prompt hook reads; without it
the CLI resolves a different folder and the banner never sees the index. (The guide read from
disk shows both as unfilled `${...}` placeholders; the values are the ones in the line above.)
Report the repo count, and if the CLI names any diverged clone
pairs, surface them plainly -- do not pick a canonical copy on the user's behalf. No
dedicated skill backs this command; running the CLI subcommand and reporting its own output
honestly is the whole job.
