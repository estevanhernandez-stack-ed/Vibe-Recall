import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolveDataHome, fallbackDataHomes } from './datahome.mjs';

const require = createRequire(import.meta.url);

export const MISSING_DEPS_MESSAGE =
  'vibe-recall: the engine dependency "ajv" is not installed. Claude Code runs ' +
  '`npm ci` in the plugin directory at install time; that step did not happen here ' +
  '(no npm on PATH, offline, or the install timed out). Run `npm ci --omit=dev` ' +
  'inside the installed plugins/vibe-recall/ directory, then retry.';

// ajv is resolved lazily and synchronously (createRequire) instead of as a
// static import. A static import makes a missing node_modules kill every
// engine command at module-load time with ERR_MODULE_NOT_FOUND, before
// vitals can say what is wrong; the hook kept working, so the failure was
// invisible until a command crashed. Resolving at first use keeps vitals
// runnable without ajv and turns the crash into a sentence that names the fix.
export function depsPresent(resolver = require.resolve) {
  try {
    resolver('ajv');
    return true;
  } catch {
    return false;
  }
}

// No tenant wall ships pre-seeded: a fresh install has nothing to wall off
// until first-run-setup asks the user to configure one. The floor mechanism
// below (loadConfig unions DEFAULT_WALLS into the effective walls, and a
// default can be added to but never subtracted) is unchanged and would
// protect any future re-seed the same way -- only the seed itself is empty.
export const DEFAULT_WALLS = [];
export const DEFAULT_EXCLUDE = ['_scratch', '_gitnexus-runner'];

// git config falls back to the global/system config when estateRoot isn't
// itself a repo, which is the common case — the estate root is a plain
// directory of repos, not a repo of its own.
function readGitIdentity(estateRoot, key) {
  try {
    const value = execFileSync('git', ['-C', estateRoot, 'config', '--get', key],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return value || null;
  } catch {
    return null;
  }
}

export function detectAuthors(estateRoot) {
  const identity = [readGitIdentity(estateRoot, 'user.name'), readGitIdentity(estateRoot, 'user.email')];
  return identity.filter(Boolean);
}

let cachedValidate = null;

// requireFn is injectable so the missing-dependency path is testable without
// uninstalling ajv; only the real require's result is cached.
export function loadValidator(requireFn = require) {
  if (requireFn === require && cachedValidate) return cachedValidate;
  let Ajv;
  try {
    const mod = requireFn('ajv');
    Ajv = mod.default || mod;
  } catch {
    throw new Error(MISSING_DEPS_MESSAGE);
  }
  const schema = JSON.parse(
    fs.readFileSync(new URL('../schemas/config.schema.json', import.meta.url), 'utf8')
  );
  const validate = new Ajv({ allErrors: true, useDefaults: true }).compile(schema);
  if (requireFn === require) cachedValidate = validate;
  return validate;
}

export function validateConfig(obj) {
  const validate = loadValidator();
  const clone = JSON.parse(JSON.stringify(obj));
  const valid = validate(clone);
  const errors = (validate.errors || []).map(e => {
    let msg = `${e.instancePath || '/'} ${e.message}`;
    if (e.keyword === 'additionalProperties' && e.params.additionalProperty) {
      msg = `/ ${e.params.additionalProperty} ${e.message}`;
    }
    return msg;
  });
  return {
    valid,
    errors,
    value: clone
  };
}

export function configPath(env = process.env) {
  return path.join(resolveDataHome(env).dir, 'config.json');
}

// Reader side only: the resolved folder's config.json when it exists, else
// the first one found in the other known folders (fallbackDataHomes in
// datahome.mjs), so a config written where an earlier version looked is still
// loaded. `fallback` says the file is not in the resolved folder. configPath
// above stays the resolved path: that is where setup writes.
export function locateConfig(env = process.env) {
  const primary = configPath(env);
  if (fs.existsSync(primary)) return { path: primary, fallback: false };
  for (const dir of fallbackDataHomes(env)) {
    const p = path.join(dir, 'config.json');
    if (fs.existsSync(p)) return { path: p, fallback: true };
  }
  return { path: primary, fallback: false };
}

export function loadConfig(env = process.env) {
  const p = locateConfig(env).path;
  if (!fs.existsSync(p)) return null;
  let obj;
  try {
    obj = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    throw new Error(`vibe-recall: malformed JSON in config at ${p}: ${e.message}`);
  }
  const { valid, errors, value } = validateConfig(obj);
  if (!valid) throw new Error(`vibe-recall: invalid config at ${p}: ${errors.join('; ')}`);
  const effectiveValue = { ...value };
  effectiveValue.walls = [...new Set([...DEFAULT_WALLS, ...(value.walls || [])])];
  effectiveValue.authors = (value.authors && value.authors.length > 0)
    ? value.authors
    : detectAuthors(value.estateRoot);
  return effectiveValue;
}
