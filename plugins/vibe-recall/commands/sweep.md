---
description: Mine the estate for prior art on a phrase or a spec file
argument-hint: "<phrase|spec-file-path>"
---

**Load the full instructions first:** read `${CLAUDE_PLUGIN_ROOT}/skills/sweep/SKILL.md` in full and follow it. This file is only the entry point; the skill is the complete instruction set, and this command shadows it, so it will not load on its own.

Engine paths for this install: plugin root `${CLAUDE_PLUGIN_ROOT}`, data folder `${CLAUDE_PLUGIN_DATA}`. Claude Code fills both in here. A SKILL.md read from disk shows them as unfilled `${...}` placeholders: put these two values in their place in every engine command line before running it. The data folder is what `--data-home` takes, and it is the folder the prompt hook reads.

Use the vibe-recall sweep skill: read skills/sweep/SKILL.md (and skills/guide/SKILL.md) and follow it.
