import fs from 'node:fs';
import path from 'node:path';
import { remoteOnly } from '../engine/remote.mjs';
import { buildShallowCard } from '../engine/cards.mjs';
import { rank } from '../engine/match.mjs';

// Structural checks on the skills/commands layer -- the only mechanical
// check this layer gets, so it carries more weight than usual. It cannot
// verify the prose is *good*, but it can verify the load-bearing claims
// (the trust rule, the no-invented-flags rule, the no-invented-subcommand
// rule) cannot silently rot as the files are edited later.

const SKILLS = ['guide', 'router', 'first-run-setup', 'sweep', 'brief', 'deepen',
  'vitals', 'session-logger', 'friction-logger'];

const COMMANDS = ['vibe-recall', 'index', 'sweep', 'brief', 'deepen', 'vitals'];

function skillBody(name) {
  return fs.readFileSync(path.join('skills', name, 'SKILL.md'), 'utf8');
}

function commandBody(name) {
  return fs.readFileSync(path.join('commands', `${name}.md`), 'utf8');
}

test.each(SKILLS)('%s has frontmatter with name and description', (s) => {
  const body = skillBody(s);
  expect(body.startsWith('---')).toBe(true);
  expect(body).toMatch(/^name:\s*\S+/m);
  expect(body).toMatch(/^description:\s*\S+/m);
});

test.each(COMMANDS)('command %s has frontmatter with a description', (c) => {
  const body = commandBody(c);
  expect(body.startsWith('---')).toBe(true);
  expect(body).toMatch(/^description:\s*\S+/m);
});

test('the brief skill states the live-verification rule verbatim', () => {
  const body = skillBody('brief');
  expect(body).toMatch(/index can suggest, only a live read can claim/i);
  expect(body).toMatch(/current HEAD/);
});

test('the brief skill hands off without inventing vibe-taker flags', () => {
  const body = skillBody('brief');
  expect(body).toMatch(/vibe-taker:capture/);
  expect(body).not.toMatch(/--repo|--feature/);
});

// Reviewer-caught gap (fix round 2): this loop checked SKILLS only, but the
// whole point of the assertion is that nothing anywhere invents a flag --
// command files are thin today, but "thin" is not the same as "structurally
// guaranteed," and a future edit to a command file could add a flag mention
// with nothing here to catch it.
test('no skill or command anywhere invents a --repo or --feature flag', () => {
  for (const s of SKILLS) {
    expect(skillBody(s)).not.toMatch(/--repo|--feature/);
  }
  for (const c of COMMANDS) {
    expect(commandBody(c)).not.toMatch(/--repo|--feature/);
  }
});

test('no skill body contains emoji', () => {
  for (const s of SKILLS) {
    expect(skillBody(s)).not.toMatch(/\p{Extended_Pictographic}/u);
  }
});

test('no command body contains emoji', () => {
  for (const c of COMMANDS) {
    expect(commandBody(c)).not.toMatch(/\p{Extended_Pictographic}/u);
  }
});

// The plan names /vibe-recall:deepen and /vibe-recall:brief as user-facing
// commands, but there is no `deepen` and no `brief` subcommand in
// engine/cli.mjs -- that work is the skill's own judgment (reading real
// source, deciding what's worth keeping), not a deterministic script. Every
// other skill that shells out must reference a subcommand that is real;
// these two must say plainly that no such subcommand exists rather than
// silently referencing one that would 404 at runtime.
test('the deepen skill states plainly that no deepen engine subcommand exists', () => {
  expect(skillBody('deepen')).toMatch(/no [`']?deepen[`']? engine subcommand/i);
});

test('the brief skill states plainly that no brief engine subcommand exists', () => {
  expect(skillBody('brief')).toMatch(/no [`']?brief[`']? engine subcommand/i);
});

test('every engine subcommand a skill references (node engine/cli.mjs <word>) actually exists in cli.mjs', () => {
  const cliSource = fs.readFileSync('engine/cli.mjs', 'utf8');
  // Derived from the real `commands` object in cli.mjs (each entry is a
  // 2-space-indented `word() {` method) rather than hardcoded, so this test
  // tracks cli.mjs instead of a copy of it that could drift.
  const actual = new Set(
    [...cliSource.matchAll(/^\s{2}(\w+)\(\)\s*\{/gm)].map(m => m[1])
  );
  // Guard: if the extraction regex ever stops matching cli.mjs's real
  // shape, fail loudly here instead of silently checking every skill
  // against an empty set (which would make every reference "pass" for the
  // wrong reason).
  expect(actual.size).toBeGreaterThan(0);
  expect(actual.has('index')).toBe(true);
  expect(actual.has('sweep')).toBe(true);
  expect(actual.has('queue')).toBe(true);
  expect(actual.has('vitals')).toBe(true);
  expect(actual.has('banner')).toBe(true);
  // And explicitly not the two invented-in-the-plan-but-never-built ones --
  // if either ever gets added for real, this line (not the loop below)
  // is what needs to change.
  expect(actual.has('deepen')).toBe(false);
  expect(actual.has('brief')).toBe(false);

  // The optional quote: invocations are written
  // node "${CLAUDE_PLUGIN_ROOT}/engine/cli.mjs" <word> ..., so the path's
  // closing quote sits between cli.mjs and the subcommand.
  let seen = 0;
  for (const s of SKILLS) {
    const body = skillBody(s);
    const referenced = [...body.matchAll(/cli\.mjs"?\s+(\w+)/g)].map(m => m[1]);
    seen += referenced.length;
    for (const word of referenced) {
      expect(actual.has(word)).toBe(true);
    }
  }
  // Guard against the loop going vacuous if the invocation shape changes.
  expect(seen).toBeGreaterThan(0);
});

// Review X3-1. Claude Code exports CLAUDE_PLUGIN_DATA to the hook process but
// not to a command the agent runs through its shell tool, so a bare
// `node engine/cli.mjs index` wrote its index where the hook never reads.
// The placeholders are substituted in a skill or command body when Claude
// Code loads it, which is the only way the real folder reaches the command
// line: every line that runs the CLI has to name the engine by plugin root
// and pass the data folder.
const ROOT_CLI = 'node "${CLAUDE_PLUGIN_ROOT}/engine/cli.mjs"';
const DATA_OPTION = '--data-home "${CLAUDE_PLUGIN_DATA}"';

test('every line that runs the CLI names it by plugin root and passes the data folder', () => {
  const bodies = [
    ...SKILLS.map(s => [`skills/${s}`, skillBody(s)]),
    ...COMMANDS.map(c => [`commands/${c}`, commandBody(c)])
  ];
  const offenders = [];
  let invocations = 0;
  for (const [name, body] of bodies) {
    for (const line of body.split(/\r?\n/)) {
      if (!/\bnode\s+\S*cli\.mjs/.test(line)) continue;
      invocations += 1;
      if (!line.includes(ROOT_CLI) || !line.includes(DATA_OPTION)) offenders.push(`${name}: ${line.trim()}`);
    }
  }
  expect(offenders).toEqual([]);
  // index, the guide's five, sweep, vitals, deepen's two, router, setup.
  expect(invocations).toBeGreaterThanOrEqual(11);
});

// A command that shadows its skill tells the agent to read SKILL.md from
// disk, and a file read from disk is not substituted: the agent would see
// the placeholders as literal text. The command body is substituted, so it
// carries both values for the skill text to be read against.
test.each(COMMANDS)('command %s states the plugin root and the data folder', (c) => {
  const body = commandBody(c);
  expect(body).toContain('${CLAUDE_PLUGIN_ROOT}');
  expect(body).toContain('${CLAUDE_PLUGIN_DATA}');
});

test('the deepen write and the setup write target the same data folder the CLI is passed', () => {
  // deepen saves through engine/store.mjs, not the CLI, so it sets the
  // explicit folder itself.
  expect(skillBody('deepen')).toMatch(/VIBE_RECALL_DATA_HOME:\s*String\.raw`\$\{CLAUDE_PLUGIN_DATA\}`/);
  // first-run-setup writes config.json into the plugin data folder, and no
  // longer offers the home folder as an alternative place to write.
  const setup = skillBody('first-run-setup');
  expect(setup).toContain('${CLAUDE_PLUGIN_DATA}/config.json');
  expect(setup).not.toMatch(/else\s+`~\/\.claude\/plugins\/data\/vibe-recall\/config\.json`/);
});

test('the guide documents the ladder as built: explicit folder, plugin data, CLAUDE_CONFIG_DIR, then ~/.claude', () => {
  const guide = skillBody('guide');
  expect(guide).toMatch(/--data-home/);
  expect(guide).toMatch(/CLAUDE_CONFIG_DIR/);
  expect(guide).toMatch(/~\/\.claude\/plugins\/data\/vibe-recall\//);
  // The read fallback and what to do when it fires.
  expect(guide).toMatch(/earlier\s+version/i);
  expect(guide).toMatch(/index read from/);
});

// The brief and sweep skills used to say a remote-only card carries README
// text, a language breakdown and a file tree. It never did. This pins the
// claim to the engine: if remote.mjs ever fetches more, or match.mjs ever
// ranks by name, the first two tests fail and the prose has to change too.
const remoteCard = () => {
  const listing = JSON.stringify([
    { name: 'stripe-checkout', url: 'https://github.com/someone/stripe-checkout' }
  ]);
  const [record] = remoteOnly({ githubAccounts: ['someone'], walls: [] }, [], () => listing);
  return buildShallowCard(record);
};

test('a remote-only card holds a name and a url and no content', () => {
  const card = remoteCard();
  expect(card.depth).toBe('shallow-remote');
  expect(card.repo).toBe('stripe-checkout');
  expect(card.remote).toBe('https://github.com/someone/stripe-checkout');
  for (const field of ['symbols', 'entrypoints', 'deps', 'claims', 'gotchas']) {
    expect(card[field]).toEqual([]);
  }
});

test('a remote-only card is never a sweep hit, even on its own name', () => {
  for (const query of ['stripe checkout', 'stripe-checkout', 'someone']) {
    expect(rank([remoteCard()], query)).toEqual([]);
  }
});

test('the skills describe a remote-only card as a name and a url', () => {
  for (const s of SKILLS) {
    expect(skillBody(s)).not.toMatch(/GitHub\s+API|language\s+breakdown|top-level\s+tree/i);
  }
  expect(skillBody('brief')).toMatch(/holds the repo's name and its url\s+and nothing else/);
  expect(skillBody('sweep')).toMatch(/hold a name and a url/);
  expect(skillBody('deepen')).toMatch(/Never write a deep card for one/);
});

// Each upgrading user runs setup a second time, so it must start from the
// config 0.1.4 wrote: a tenant wall forgotten there is a tenant indexed.
test('setup starts from an earlier config and keeps its walls', () => {
  const setup = skillBody('first-run-setup');
  expect(setup).toMatch(/config an earlier version left behind/);
  expect(setup).toMatch(/Name every wall in it/);
  expect(setup).toMatch(/do not read the `~\/\.claude` file/);
});
