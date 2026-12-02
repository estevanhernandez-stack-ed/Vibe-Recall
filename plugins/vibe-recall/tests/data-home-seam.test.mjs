import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import * as datahome from '../engine/datahome.mjs';
import * as store from '../engine/store.mjs';
import * as config from '../engine/config.mjs';
import { makeEstate, cleanEstate, RICH_SPEC } from './fixture-estate.mjs';

// The seam this file guards: Claude Code gives CLAUDE_PLUGIN_DATA to the hook
// process, but not to a command the agent runs through its shell tool. Before
// this fix the hook read cards from the platform folder while every CLI
// command wrote them under ~/.claude, so /vibe-recall:index filled an index
// the banner never saw. The skills now pass the folder to the CLI with
// --data-home; these tests prove both sides land on one directory, that the
// no-argument fallback honours CLAUDE_CONFIG_DIR, and that an index or config
// left where an earlier version wrote it is still found.
//
// Every home, config dir and data folder here is a temp directory. Nothing
// reads or writes a real ~/.claude*.

const slash = p => p.split(path.sep).join('/');
const LEGACY = '.claude/plugins/data/vibe-recall';

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-recall-seam-'));
  const home = path.join(root, 'home');
  const pluginData = path.join(root, 'plugin-data');
  const configDir = path.join(root, 'config-dir');
  for (const d of [home, pluginData, configDir]) fs.mkdirSync(d, { recursive: true });
  return {
    root, home, pluginData, configDir,
    legacyDir: path.join(home, ...LEGACY.split('/')),
    clean: () => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  };
}

// The child's environment: this sandbox's home, and none of the three
// variables the ladder reads unless the test passes one.
function childEnv(sb, over = {}) {
  const env = { ...process.env, HOME: sb.home, USERPROFILE: sb.home };
  for (const k of ['CLAUDE_PLUGIN_DATA', 'CLAUDE_CONFIG_DIR', 'VIBE_RECALL_DATA_HOME']) delete env[k];
  return { ...env, ...over };
}

function cli(sb, args, over = {}) {
  return spawnSync('node', ['engine/cli.mjs', ...args], { encoding: 'utf8', env: childEnv(sb, over) });
}

function hook(sb, prompt, over = {}) {
  return spawnSync('node', ['engine/hook.mjs'], {
    encoding: 'utf8',
    input: JSON.stringify({ user_input: prompt, cwd: sb.root }),
    env: childEnv(sb, over)
  });
}

const card = (over = {}) => ({
  schemaVersion: 1, repo: 'X', origin: 'local', path: '/p', remote: null,
  canonical: true, siblings: [], diverged: false, provenance: 'own',
  provenanceKnown: true, dedupVerified: true, head: 'abc', lastCommit: 1000,
  indexedAt: new Date().toISOString(), depth: 'shallow', stack: {}, deps: [],
  entrypoints: [], symbols: [], claims: [], gotchas: [], recallHits: 0,
  skippedSecretFiles: 0, skippedByFilename: 0, skippedByContent: 0,
  scanTruncated: false, truncatedBy: [], ...over
});

function writeCards(dir, cards) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'cards.json'), JSON.stringify({ schemaVersion: 1, cards }, null, 2));
}

function writeConfig(dir, estateRoot) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'),
    JSON.stringify({ schemaVersion: 1, estateRoot, walls: ['Acme'] }));
}

const BUILD_PROMPT = 'build a stripe checkout for this app';

test('the suite itself runs against a throwaway home, never a real config home', () => {
  expect(process.env.VIBE_RECALL_TEST_HOME).toBeTruthy();
  expect(process.env.HOME).toBe(process.env.VIBE_RECALL_TEST_HOME);
  expect(process.env.USERPROFILE).toBe(process.env.VIBE_RECALL_TEST_HOME);
  expect(process.env.CLAUDE_CONFIG_DIR).toBeUndefined();
  expect(process.env.CLAUDE_PLUGIN_DATA).toBeUndefined();
});

describe('one data folder for the hook and the CLI', () => {
  test('an explicit data folder wins over every other tier and equals what the hook resolves from CLAUDE_PLUGIN_DATA', () => {
    const hookSide = datahome.resolveDataHome({ CLAUDE_PLUGIN_DATA: '/pd/vibe-recall-mkt', HOME: '/home/e' });
    const cliSide = datahome.resolveDataHome({
      VIBE_RECALL_DATA_HOME: '/pd/vibe-recall-mkt',
      CLAUDE_PLUGIN_DATA: '/somewhere/else',
      CLAUDE_CONFIG_DIR: '/cfg',
      HOME: '/home/e'
    });
    expect(cliSide).toEqual({ dir: '/pd/vibe-recall-mkt', tier: 0 });
    expect(cliSide.dir).toBe(hookSide.dir);
  });

  test('the lane repro: the CLI indexes with --data-home, the hook reads CLAUDE_PLUGIN_DATA, and the banner sees that index', () => {
    const sb = sandbox();
    const estateRoot = makeEstate(RICH_SPEC);
    try {
      writeConfig(sb.pluginData, estateRoot);

      // The CLI as the agent's shell runs it: no CLAUDE_PLUGIN_DATA at all.
      const indexed = cli(sb, ['index', '--data-home', sb.pluginData]);
      expect(indexed.status).toBe(0);
      expect(indexed.stdout).toContain(`-> ${slash(sb.pluginData)}/cards.json`);
      expect(fs.existsSync(path.join(sb.pluginData, 'cards.json'))).toBe(true);
      // And nothing leaked into the home fallback the old CLI used.
      expect(fs.existsSync(path.join(sb.legacyDir, 'cards.json'))).toBe(false);

      // The hook as Claude Code runs it: CLAUDE_PLUGIN_DATA, no option.
      const banner = hook(sb, BUILD_PROMPT, { CLAUDE_PLUGIN_DATA: sb.pluginData });
      expect(banner.status).toBe(0);
      expect(banner.stdout).toMatch(/you have built this before/);
      expect(banner.stdout).toMatch(/GoodApp/);
      expect(banner.stdout).not.toMatch(/no index yet/);
    } finally {
      cleanEstate(estateRoot);
      sb.clean();
    }
  });

  test('--data-home=<dir> is accepted too, and the option never leaks into a sweep query', () => {
    const sb = sandbox();
    try {
      writeCards(sb.pluginData, [card({ repo: 'Findable', claims: ['stripe checkout flow'] })]);
      const miss = cli(sb, ['sweep', '--data-home', sb.pluginData, 'quantum', 'bicycle']);
      expect(miss.status).toBe(0);
      expect(miss.stdout).toContain('No prior art in your estate for "quantum bicycle".');

      const hit = cli(sb, ['sweep', 'stripe', 'checkout', `--data-home=${sb.pluginData}`]);
      expect(hit.status).toBe(0);
      expect(hit.stdout).toMatch(/Findable/);
    } finally {
      sb.clean();
    }
  });

  test('an empty or unsubstituted --data-home is refused, not silently replaced by a fallback folder', () => {
    const sb = sandbox();
    try {
      writeCards(sb.legacyDir, [card({ repo: 'Legacy' })]);
      const before = fs.readFileSync(path.join(sb.legacyDir, 'cards.json'), 'utf8');
      // What a shell hands the CLI when the placeholder was never filled in:
      // an empty string, a missing value, or the literal placeholder text.
      for (const args of [
        ['sweep', '--data-home', '', 'stripe'],
        ['vitals', '--data-home'],
        ['sweep', '--data-home', '${CLAUDE_PLUGIN_DATA}', 'stripe'],
        ['vitals', '--data-home=']
      ]) {
        const r = cli(sb, args);
        expect(r.status).toBe(2);
        expect(r.stderr).toMatch(/vibe-recall.*data folder/i);
        expect(r.stdout).toBe('');
      }
      expect(fs.readFileSync(path.join(sb.legacyDir, 'cards.json'), 'utf8')).toBe(before);
      // The literal placeholder never became a folder next to the engine.
      expect(fs.existsSync('${CLAUDE_PLUGIN_DATA}')).toBe(false);
      expect(fs.readdirSync(sb.pluginData)).toEqual([]);
      expect(() => datahome.resolveDataHome({ VIBE_RECALL_DATA_HOME: '', HOME: '/home/e' }))
        .toThrow(/vibe-recall.*data folder/i);
      expect(() => datahome.resolveDataHome({ VIBE_RECALL_DATA_HOME: '\\\\server\\share\\x' }))
        .toThrow(/vibe-recall.*UNC/i);
    } finally {
      sb.clean();
    }
  });
});

describe('tier 2 honours CLAUDE_CONFIG_DIR', () => {
  test('with nothing passed and CLAUDE_CONFIG_DIR set, the data folder is under it, not under ~/.claude', () => {
    expect(datahome.resolveDataHome({ CLAUDE_CONFIG_DIR: '/home/e/.claude-seat', HOME: '/home/e' }))
      .toEqual({ dir: '/home/e/.claude-seat/plugins/data/vibe-recall', tier: 2 });
    expect(datahome.resolveDataHome({ CLAUDE_CONFIG_DIR: 'C:\\Users\\t\\.claude-seat\\', USERPROFILE: 'C:\\Users\\t' }).dir)
      .toBe('C:/Users/t/.claude-seat/plugins/data/vibe-recall');
    // No CLAUDE_CONFIG_DIR: the location every earlier version used.
    expect(datahome.resolveDataHome({ HOME: '/home/e' }).dir).toBe('/home/e/.claude/plugins/data/vibe-recall');
  });

  test('a UNC CLAUDE_CONFIG_DIR is refused by name', () => {
    expect(() => datahome.resolveDataHome({ CLAUDE_CONFIG_DIR: '\\\\server\\share\\cfg', HOME: '/home/e' }))
      .toThrow(/vibe-recall.*CLAUDE_CONFIG_DIR.*UNC/i);
  });

  test('the CLI with no option writes its index under CLAUDE_CONFIG_DIR', () => {
    const sb = sandbox();
    const estateRoot = makeEstate(RICH_SPEC);
    try {
      const tier2 = path.join(sb.configDir, 'plugins', 'data', 'vibe-recall');
      writeConfig(tier2, estateRoot);
      const r = cli(sb, ['index'], { CLAUDE_CONFIG_DIR: sb.configDir });
      expect(r.status).toBe(0);
      expect(fs.existsSync(path.join(tier2, 'cards.json'))).toBe(true);
      expect(fs.existsSync(path.join(sb.legacyDir, 'cards.json'))).toBe(false);
    } finally {
      cleanEstate(estateRoot);
      sb.clean();
    }
  });
});

describe('reads fall back to where an earlier version wrote; writes never do', () => {
  test('fallbackDataHomes lists the other known folders in order, without the resolved one', () => {
    // The config home is ~/.claude (no CLAUDE_CONFIG_DIR): its legacy folder is offered.
    expect(datahome.fallbackDataHomes({
      CLAUDE_PLUGIN_DATA: '/pd/vibe-recall-mkt', HOME: '/home/e'
    })).toEqual(['/home/e/.claude/plugins/data/vibe-recall']);
    expect(datahome.fallbackDataHomes({
      VIBE_RECALL_DATA_HOME: '/pd/vibe-recall-mkt', CLAUDE_CONFIG_DIR: '/home/e/.claude/', HOME: '/home/e'
    })).toEqual(['/home/e/.claude/plugins/data/vibe-recall']);
    // The same home spelled the Windows way, in another case, is still that home.
    expect(datahome.fallbackDataHomes({
      CLAUDE_PLUGIN_DATA: 'C:\\pd\\vibe-recall-mkt', CLAUDE_CONFIG_DIR: 'c:\\users\\t\\.claude', USERPROFILE: 'C:\\Users\\t'
    })).toEqual(['c:/users/t/.claude/plugins/data/vibe-recall', 'C:/Users/t/.claude/plugins/data/vibe-recall']);
    // Another config home: its own folder only, never ~/.claude.
    expect(datahome.fallbackDataHomes({
      CLAUDE_PLUGIN_DATA: '/pd/vibe-recall-mkt', CLAUDE_CONFIG_DIR: '/cfg', HOME: '/home/e'
    })).toEqual(['/cfg/plugins/data/vibe-recall']);
    expect(datahome.fallbackDataHomes({
      VIBE_RECALL_DATA_HOME: '/pd/vibe-recall-mkt', CLAUDE_CONFIG_DIR: '/cfg', HOME: '/home/e'
    })).toEqual(['/cfg/plugins/data/vibe-recall']);
    expect(datahome.fallbackDataHomes({
      CLAUDE_CONFIG_DIR: 'C:\\Users\\t\\.claude-seat', USERPROFILE: 'C:\\Users\\t'
    })).toEqual([]);
    // Resolved IS the home fallback: nothing else is known.
    expect(datahome.fallbackDataHomes({ HOME: '/home/e' })).toEqual([]);
    // CLAUDE_CONFIG_DIR pointing at ~/.claude names the same folder twice.
    expect(datahome.fallbackDataHomes({ CLAUDE_CONFIG_DIR: '/home/e/.claude', HOME: '/home/e' })).toEqual([]);
    // A UNC home is skipped here, not thrown: tier 1 never needed HOME.
    expect(datahome.fallbackDataHomes({ CLAUDE_PLUGIN_DATA: '/pd', HOME: '\\\\server\\share\\home' })).toEqual([]);
  });

  test('the hook finds an index left in the legacy folder when its own folder has none, and says where it read it', () => {
    const sb = sandbox();
    try {
      writeCards(sb.legacyDir, [card({ repo: 'LegacyHit', claims: ['stripe checkout flow'] })]);
      const r = hook(sb, BUILD_PROMPT, { CLAUDE_PLUGIN_DATA: sb.pluginData });
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(/you have built this before/);
      expect(r.stdout).toMatch(/LegacyHit/);
      expect(r.stdout).toContain(`${slash(sb.legacyDir)}/cards.json`);
      // Reading it changed nothing on disk.
      expect(fs.readdirSync(sb.pluginData)).toEqual([]);
    } finally {
      sb.clean();
    }
  });

  test('a session in another config home never reads the ~/.claude folder: neither the hook nor the CLI', () => {
    const sb = sandbox();
    try {
      writeCards(sb.legacyDir, [card({ repo: 'OtherHomeRepo', claims: ['stripe checkout flow'] })]);
      const legacyFile = `${slash(sb.legacyDir)}/cards.json`;
      const env = { CLAUDE_PLUGIN_DATA: sb.pluginData, CLAUDE_CONFIG_DIR: sb.configDir };

      const banner = hook(sb, BUILD_PROMPT, env);
      expect(banner.status).toBe(0);
      expect(banner.stdout).toMatch(/no index yet/);
      expect(banner.stdout).not.toMatch(/OtherHomeRepo/);
      expect(banner.stdout).not.toContain(legacyFile);

      const sweep = cli(sb, ['sweep', 'stripe checkout', '--data-home', sb.pluginData], { CLAUDE_CONFIG_DIR: sb.configDir });
      expect(sweep.stdout).not.toMatch(/OtherHomeRepo/);
      expect(sweep.stderr).not.toContain(legacyFile);
      // Nothing was copied into this home's folder either.
      expect(fs.readdirSync(sb.pluginData)).toEqual([]);

      // An index under CLAUDE_CONFIG_DIR (a CLI run with no option) is this
      // home's own, and is still found.
      writeCards(path.join(sb.configDir, 'plugins', 'data', 'vibe-recall'),
        [card({ repo: 'ConfigDirHit', claims: ['stripe checkout flow'] })]);
      const own = hook(sb, BUILD_PROMPT, env).stdout;
      expect(own).toMatch(/ConfigDirHit/);
      expect(own).not.toMatch(/OtherHomeRepo/);
    } finally {
      sb.clean();
    }
  });

  test('an index in the resolved folder always wins, and the banner then names no other location', () => {
    const sb = sandbox();
    try {
      writeCards(sb.legacyDir, [card({ repo: 'LegacyHit', claims: ['stripe checkout flow'] })]);
      writeCards(sb.pluginData, [card({ repo: 'CurrentHit', claims: ['stripe checkout flow'] })]);
      const r = hook(sb, BUILD_PROMPT, { CLAUDE_PLUGIN_DATA: sb.pluginData });
      expect(r.stdout).toMatch(/CurrentHit/);
      expect(r.stdout).not.toMatch(/LegacyHit/);
      expect(r.stdout).not.toContain(slash(sb.legacyDir));
    } finally {
      sb.clean();
    }
  });

  test('readCardsFrom reports the file it read and whether that was a fallback', () => {
    const sb = sandbox();
    try {
      const env = { CLAUDE_PLUGIN_DATA: sb.pluginData, HOME: sb.home };
      expect(store.readCardsFrom(env)).toEqual({
        cards: [], path: `${slash(sb.pluginData)}/cards.json`, fallback: false
      });
      writeCards(sb.legacyDir, [card({ repo: 'Legacy' })]);
      const fromLegacy = store.readCardsFrom(env);
      expect(fromLegacy.fallback).toBe(true);
      expect(fromLegacy.path).toBe(`${slash(sb.legacyDir)}/cards.json`);
      expect(fromLegacy.cards.map(c => c.repo)).toEqual(['Legacy']);
      expect(store.readCards(env).map(c => c.repo)).toEqual(['Legacy']);
      // saveCards never follows the fallback.
      expect(store.saveCards([card({ repo: 'New' })], env)).toBe(`${slash(sb.pluginData)}/cards.json`);
      expect(store.readCardsFrom(env).fallback).toBe(false);
    } finally {
      sb.clean();
    }
  });

  test('CLI reads find a legacy index, say which file they used on stderr, and leave it untouched', () => {
    const sb = sandbox();
    try {
      writeCards(sb.legacyDir, [card({ repo: 'LegacyHit', claims: ['stripe checkout flow'] })]);
      const legacyFile = path.join(sb.legacyDir, 'cards.json');
      const before = fs.readFileSync(legacyFile, 'utf8');

      const vitals = cli(sb, ['vitals', '--data-home', sb.pluginData]);
      expect(vitals.status).toBe(0);
      expect(vitals.stdout).toMatch(/repos indexed\s+1/);
      expect(vitals.stderr).toContain(`${slash(sb.legacyDir)}/cards.json`);
      expect(fs.readdirSync(sb.pluginData)).toEqual([]);

      // A sweep records its hit counts, and writers only ever write the
      // resolved folder: the old file stays byte for byte as it was.
      const sweep = cli(sb, ['sweep', 'stripe', 'checkout', '--data-home', sb.pluginData]);
      expect(sweep.status).toBe(0);
      expect(sweep.stdout).toMatch(/LegacyHit/);
      expect(sweep.stderr).toContain(`${slash(sb.legacyDir)}/cards.json`);
      expect(fs.readFileSync(legacyFile, 'utf8')).toBe(before);
      const current = JSON.parse(fs.readFileSync(path.join(sb.pluginData, 'cards.json'), 'utf8'));
      expect(current.cards.map(c => [c.repo, c.recallHits])).toEqual([['LegacyHit', 1]]);

      // Now the resolved folder has its own file, so nothing falls back.
      const again = cli(sb, ['vitals', '--data-home', sb.pluginData]);
      expect(again.stderr).toBe('');
    } finally {
      sb.clean();
    }
  });

  test('a config left in the legacy folder is still loaded, named on stderr, and the index lands in the resolved folder', () => {
    const sb = sandbox();
    const estateRoot = makeEstate(RICH_SPEC);
    try {
      writeConfig(sb.legacyDir, estateRoot);
      const legacyConfig = path.join(sb.legacyDir, 'config.json');
      const before = fs.readFileSync(legacyConfig, 'utf8');

      const env = { VIBE_RECALL_DATA_HOME: sb.pluginData, HOME: sb.home };
      expect(config.locateConfig(env)).toEqual({ path: legacyConfig, fallback: true });
      expect(config.loadConfig(env).estateRoot).toBe(estateRoot);
      // configPath stays the place setup writes: the resolved folder.
      expect(config.configPath(env)).toBe(path.join(sb.pluginData, 'config.json'));

      const r = cli(sb, ['index', '--data-home', sb.pluginData]);
      expect(r.status).toBe(0);
      expect(r.stderr).toContain(legacyConfig);
      expect(r.stdout).toContain(`-> ${slash(sb.pluginData)}/cards.json`);
      expect(fs.readdirSync(sb.legacyDir)).toEqual(['config.json']);
      expect(fs.readFileSync(legacyConfig, 'utf8')).toBe(before);
    } finally {
      cleanEstate(estateRoot);
      sb.clean();
    }
  });
});
