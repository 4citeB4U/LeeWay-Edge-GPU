/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.CONTINUUM.TESTS
TAG: LEEWAY.LCE.CONTINUUM_ROOT_RESOLVER.TEST.V1
WHAT: Validate portable Continuum root resolution with exact source-hash verification.
WHY: Prevent a nonexistent personal path from becoming a universal runtime identity.
WHO: Creator-authorized LeeWay engineering; synthetic files are TEST_ONLY.
WHERE: tests/virtual-gpu/lce-continuum-root-resolver.test.mjs
WHEN: 2026-12-13.
LICENSE: MIT
ASSURANCE: Source-level tests; no production deployment implied.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';

import {buildContinuumCandidates, resolveContinuumRoot,
  CONTINUUM_SOURCE_FILES} from '../../contracts/lce-continuum-root-resolver.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
function fixtureRoot(valid = true) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lce-root-'));
  const expected = {};
  for (const file of CONTINUUM_SOURCE_FILES) {
    const bytes = Buffer.from(`${file}:${valid ? 'canonical' : 'tampered'}`);
    fs.writeFileSync(path.join(dir, file), bytes);
    expected[file] = sha(bytes);
  }
  return {dir, expected};
}

test('candidate list comes only from supplied discovery inputs', () => {
  const list = buildContinuumCandidates({
    envValue: path.join(path.sep, 'nonexistent', 'continuum'),
    discoveredPaths: [path.join(path.sep, 'runtime', 'providers', 'continuum', 'service.mjs')],
    explicitRoots: ['/approved/continuum', '/approved/continuum']
  });
  assert.equal(list.length, 3);
  assert.ok(list.some(item => item.endsWith(path.join('providers', 'continuum'))));
});

test('resolver accepts a root only with all exact canonical source hashes', () => {
  const good = fixtureRoot();
  const bad = fixtureRoot(false);
  const result = resolveContinuumRoot({candidates: [bad.dir, good.dir], expectedHashes: good.expected});
  assert.equal(result.status, 'RESOLVED');
  assert.equal(result.root, good.dir);
  assert.deepEqual(result.verifiedFiles, [...CONTINUUM_SOURCE_FILES]);
  assert.equal(result.productionAccepted, false);
});

test('resolver fails closed on empty candidates, bad pins and missing files', () => {
  const good = fixtureRoot();
  assert.throws(() => resolveContinuumRoot({candidates: [], expectedHashes: good.expected}),
    /LCE_CONTINUUM_ROOT_CANDIDATES_EMPTY/);
  assert.throws(() => resolveContinuumRoot({candidates: [good.dir], expectedHashes: {}}),
    /LCE_CONTINUUM_HASH_PIN_INVALID/);
  assert.throws(() => resolveContinuumRoot({candidates: [good.dir],
    expectedHashes: {...good.expected, 'service.mjs': 'a'.repeat(64)}}),
    /LCE_CONTINUUM_ROOT_UNRESOLVED/);
  const missing = fixtureRoot();
  fs.unlinkSync(path.join(missing.dir, 'durable-provider-adapter.mjs'));
  assert.throws(() => resolveContinuumRoot({candidates: [missing.dir], expectedHashes: missing.expected}),
    /LCE_CONTINUUM_ROOT_UNRESOLVED/);
});
