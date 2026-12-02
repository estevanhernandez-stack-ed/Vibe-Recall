import path from 'node:path';

// A UNC network path (\\server\share\... or its less common //server/share/...
// form) cannot survive the forward-slash normalization below: two leading
// separator characters carry the "this is a network root, not a
// filesystem-relative path" meaning, and path.posix.join collapses a doubled
// leading slash down to one. That turns \\server\share\vibe-recall into
// /server/share/vibe-recall, which fs then resolves root-relative to
// whatever drive the process happens to be running from -- a plausible-
// looking local path that is not where the user pointed the environment
// variable, with no error anywhere in the chain.
//
// This check lives here, not in a downstream consumer like store.mjs, and
// applies to every raw input this function reads (CLAUDE_PLUGIN_DATA on
// tier 1, HOME or USERPROFILE on tier 2) *before* any transformation. It has
// to: tier 2's own path.posix.join below already destroys the UNC signal
// before returning `dir`, so a check placed downstream of that join can only
// ever see the collapsed, already-ambiguous result -- exactly the gap a
// prior fix round left open by checking store.mjs's cardsPath instead of
// here. The invariant belongs where the transformation happens, once, so
// every caller (store.mjs, config.mjs, anything future) inherits it for
// free instead of each having to re-apply its own copy.
const UNC_PREFIX = /^[\\/]{2}[^\\/]/;

function refuseIfUnc(value, varName) {
  if (UNC_PREFIX.test(value)) {
    throw new Error(
      `vibe-recall: ${varName} looks like a UNC network path (${value}). ` +
      'Refusing to guess a local-drive location rather than silently writing to ' +
      `the wrong place -- point ${varName} at a local path instead.`
    );
  }
}

// The explicit data folder. engine/cli.mjs sets it from its --data-home
// option; a script that calls store.mjs directly passes it in `env`.
//
// Why it exists: Claude Code exports CLAUDE_PLUGIN_DATA to hook processes but
// not to a command the agent runs through its shell tool. The hook therefore
// resolved tier 1 while every CLI command resolved tier 2, and
// /vibe-recall:index wrote an index the banner never read. The skill and
// command Markdown now pass the folder on the command line (Claude Code
// substitutes the real path into the text the agent sees), and an explicit
// value wins over everything so both sides land on one directory.
export const EXPLICIT_DATA_HOME = 'VIBE_RECALL_DATA_HOME';

const SUBDIR = 'plugins/data/vibe-recall';
const UNFILLED_PLACEHOLDER = /\$\{[^}]*\}/;

function forwardSlashes(value) {
  return value.split(path.win32.sep).join('/');
}

export function resolveDataHome(env = process.env) {
  const explicit = env[EXPLICIT_DATA_HOME];
  if (explicit !== undefined) {
    // An empty value, or the placeholder text itself, is what arrives when
    // the Markdown was read without substitution. Falling through to a lower
    // tier here would silently recreate the split this option closes.
    if (!explicit || UNFILLED_PLACEHOLDER.test(explicit)) {
      throw new Error(
        `vibe-recall: an explicit data folder was passed (--data-home or ${EXPLICIT_DATA_HOME}) ` +
        `but it is empty or still an unfilled placeholder ("${explicit}"). Pass the real path: ` +
        'the /vibe-recall command text names it. Refusing to guess another folder.'
      );
    }
    refuseIfUnc(explicit, '--data-home');
    return { dir: explicit, tier: 0 };
  }
  if (env.CLAUDE_PLUGIN_DATA) {
    refuseIfUnc(env.CLAUDE_PLUGIN_DATA, 'CLAUDE_PLUGIN_DATA');
    return { dir: env.CLAUDE_PLUGIN_DATA, tier: 1 };
  }
  // Tier 2, used only when nothing was passed. CLAUDE_CONFIG_DIR is present
  // in the shell tool's environment when the user set it, and a config home
  // that is not ~/.claude must not have its plugin data written into
  // ~/.claude, which may be a different Claude Code config home.
  if (env.CLAUDE_CONFIG_DIR) {
    refuseIfUnc(env.CLAUDE_CONFIG_DIR, 'CLAUDE_CONFIG_DIR');
    return { dir: path.posix.join(forwardSlashes(env.CLAUDE_CONFIG_DIR), SUBDIR), tier: 2 };
  }
  const home = env.HOME || env.USERPROFILE;
  if (home) {
    // HOME wins over USERPROFILE when both are set (see the test below) --
    // name whichever one actually supplied the value, so the error tells
    // the user exactly which variable to change rather than a generic
    // "home directory" that could point them at the wrong one.
    const varName = env.HOME ? 'HOME' : 'USERPROFILE';
    refuseIfUnc(home, varName);
    return {
      dir: path.posix.join(forwardSlashes(home), '.claude', SUBDIR),
      tier: 2
    };
  }
  throw new Error(
    'vibe-recall: no writable data home. Set CLAUDE_PLUGIN_DATA or HOME. ' +
    'Refusing to write silently.'
  );
}

// The other folders a data file may have been written to, nearest first,
// without the resolved one. Readers (store.mjs readCardsFrom, config.mjs
// locateConfig) try these only when the resolved folder has no file, so an
// index or config written by 0.1.4 and earlier (always
// ~/.claude/plugins/data/vibe-recall) or by a CLI run that was passed nothing
// is still found. Writers never use this list. Kept for one release cycle.
//
// A UNC-shaped value is skipped rather than thrown: this list is advisory,
// and resolveDataHome has already accepted the folder that matters.
//
// The ~/.claude folder is offered only to a session whose config home IS
// ~/.claude (CLAUDE_CONFIG_DIR unset, or pointing there). 0.1.4 wrote under
// ~/.claude whatever CLAUDE_CONFIG_DIR said, so on a machine with two config
// homes that folder may hold an index built from the other one. A banner in
// one home naming repos indexed from another is a worse outcome than asking
// for one more /vibe-recall:index, so a session in another home never reads
// it.
export function fallbackDataHomes(env = process.env) {
  const sameFolder = dir => forwardSlashes(dir).replace(/\/+$/, '');
  // Drive-letter paths compare without case: C:\Users\t and c:/users/t are
  // one folder on the only platform that writes them.
  const folderKey = dir => {
    const f = sameFolder(dir);
    return /^[a-z]:/i.test(f) ? f.toLowerCase() : f;
  };
  const resolved = sameFolder(resolveDataHome(env).dir);
  const out = [];
  const add = (raw, suffix) => {
    if (!raw || UNC_PREFIX.test(raw)) return;
    const dir = sameFolder(suffix ? path.posix.join(forwardSlashes(raw), suffix) : raw);
    if (dir !== resolved && !out.includes(dir)) out.push(dir);
  };
  add(env.CLAUDE_PLUGIN_DATA);
  add(env.CLAUDE_CONFIG_DIR, SUBDIR);
  const home = env.HOME || env.USERPROFILE;
  const anotherConfigHome = Boolean(env.CLAUDE_CONFIG_DIR) && Boolean(home) &&
    folderKey(env.CLAUDE_CONFIG_DIR) !== folderKey(path.posix.join(forwardSlashes(home), '.claude'));
  if (!anotherConfigHome) add(home, `.claude/${SUBDIR}`);
  return out;
}
