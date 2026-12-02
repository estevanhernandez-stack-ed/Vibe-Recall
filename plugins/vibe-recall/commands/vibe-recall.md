---
description: Route to the next vibe-recall step
---

Use the vibe-recall router skill: read skills/router/SKILL.md (and skills/guide/SKILL.md) and follow it.

Engine paths for this install: plugin root `${CLAUDE_PLUGIN_ROOT}`, data folder `${CLAUDE_PLUGIN_DATA}`. Claude Code fills both in here. A SKILL.md read from disk shows them as unfilled `${...}` placeholders: put these two values in their place in every engine command line before running it. The data folder is what `--data-home` takes, and it is the folder the prompt hook reads.
