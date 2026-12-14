/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.CONTINUUM.ROOT_RESOLUTION
TAG: LEEWAY.LCE.CONTINUUM_ROOT_RESOLVER.V1
WHAT: Resolve the canonical Continuum root from discovered candidates with source-hash verification.
WHY: Replace a nonexistent hardcoded environment path without making a personal path universal.
WHO: Creator-authorized LeeWay engineering; Runtime discovery supplies candidates.
WHERE: contracts/lce-continuum-root-resolver.mjs
WHEN: 2026-12-13.
HOW: Explicit candidate list, exact SHA-256 verification, fail closed, no home/drive fallback.
LICENSE: MIT
ASSURANCE: Resolver only; deployment and owner authorization remain separate.
*/
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

const FILES = ['service.mjs', 'sqlite-provider.mjs', 'durable-provider-adapter.mjs'];
const fail = (code, details) => {
  const e = new Error(code);
  e.code = code;
  e.details = details;
  throw e;
};

/**
 * Build candidates only from canonical discovery inputs.
 * No implicit os.homedir(), drive-letter or personal-computer fallback.
 */
export function buildContinuumCandidates({envValue, discoveredPaths = [], explicitRoots = []} = {}) {
  const candidates = [];
  const seen = new Set();
  const add = value => {
    if (typeof value !== 'string' || !value.trim()) return;
    const normalized = path.normalize(value);
    if (!seen.has(normalized)) { seen.add(normalized); candidates.push(normalized); }
  };
  add(envValue);
  for (const entry of discoveredPaths) {
    if (typeof entry !== 'string' || !entry.trim()) continue;
    add(path.extname(entry) ? path.dirname(entry) : entry);
  }
  for (const root of explicitRoots) add(root);
  return Object.freeze(candidates);
}

/** Verify exact canonical source identity and return the first valid root. */
export function resolveContinuumRoot({candidates = [], expectedHashes = {},
  readFile = file => fs.readFileSync(file)} = {}) {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    fail('LCE_CONTINUUM_ROOT_CANDIDATES_EMPTY');
  }
  for (const key of FILES) {
    if (!/^[a-f0-9]{64}$/.test(expectedHashes[key] ?? '')) {
      fail('LCE_CONTINUUM_HASH_PIN_INVALID', {file: key});
    }
  }
  const rejections = [];
  for (const root of candidates) {
    const hashes = {};
    let ok = true;
    for (const file of FILES) {
      try {
        hashes[file] = createHash('sha256').update(readFile(path.join(root, file))).digest('hex');
        if (hashes[file] !== expectedHashes[file]) ok = false;
      } catch {
        hashes[file] = null;
        ok = false;
      }
    }
    if (ok) {
      return Object.freeze({status: 'RESOLVED', root, hashes: Object.freeze(hashes),
        verifiedFiles: Object.freeze([...FILES]), productionAccepted: false});
    }
    rejections.push({root, hashes});
  }
  fail('LCE_CONTINUUM_ROOT_UNRESOLVED', {rejections});
}

export const CONTINUUM_SOURCE_FILES = Object.freeze([...FILES]);
