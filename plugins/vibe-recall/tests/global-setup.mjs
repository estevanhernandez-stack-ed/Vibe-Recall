import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The engine's reader side falls back to the data folders an earlier version
// used, and those are derived from HOME / USERPROFILE and CLAUDE_CONFIG_DIR.
// Most subprocess tests spread process.env into the child, so without this
// the suite would probe (and, on a tier-2 write, create files under) the real
// config homes of whoever runs it, and pass or fail on what is installed
// there. Point every home at one throwaway folder for the whole run instead.
// Tests that need a specific home still pass their own.
export default function globalSetup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-recall-test-home-'));
  process.env.VIBE_RECALL_TEST_HOME = home;
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  delete process.env.CLAUDE_CONFIG_DIR;
  delete process.env.CLAUDE_PLUGIN_DATA;
  delete process.env.VIBE_RECALL_DATA_HOME;
}
