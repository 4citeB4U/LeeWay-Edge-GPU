/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.MINING.DIVISION.QUALIFICATION
TAG: LEEWAY.LCE.NATIVE.SHA256D.LINUX.TEST.V1
WHAT: Compile and dispatch the existing native SHA256d kernel through the existing CPU pool.
WHY: Prove bounded local allocation and reference-validated execution without a provider or benchmark.
AUTHORITY: TEST_ONLY. No Formula, Veritas, Receipt or production admission claim.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCpuResourcePool, createNodeCpuWorkerFactory } from '../../core/cpu-resource-pool.mjs';
import { headerWithNonce, sha256d } from '../../mining/sha256d.mjs';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const header = '01000000' + '00'.repeat(32) +
  '3ba3edfd7a7b12b27ac72c3e67768f617fc81bc3888a51323a9fb8aa4b1e5e4a' +
  '29ab5f49ffff001d1dac2b7c';

test('Linux native SHA256d uses bounded existing-pool allocation and reference validation', { skip: process.platform !== 'linux' }, async () => {
  const temp = await mkdtemp(join(tmpdir(), 'leeway-lce-sha256d-'));
  const binary = join(temp, 'leeway_sha256d_cli');
  const prior = process.env.LEEWAY_LCE_SHA256D_BINARY;
  try {
    execFileSync('g++', ['-std=c++17', '-O2', join(root, 'native/windows/software-gpu/leeway-sha256d.cpp'), join(root, 'native/lce/leeway-sha256d-cli.cpp'), '-I', join(root, 'native/lce'), '-o', binary], { stdio: 'pipe' });
    process.env.LEEWAY_LCE_SHA256D_BINARY = binary;
    const workerFile = new URL('../../native/lce/node-sha256d.worker.mjs', import.meta.url);
    const factory = createNodeCpuWorkerFactory({ WorkerCtor: Worker, workerFile });
    const task = { op: 'SHA256D_BATCH', headerHex: header, startNonce: 7, count: 4 };
    const direct = await factory.run(task);
    assert.equal(direct.referenceVerified, true);
    assert.equal(direct.count, 4);
    for (let i = 0; i < direct.count; i++) assert.equal(direct.digestsHex.slice(i * 64, (i + 1) * 64), sha256d(headerWithNonce(header, 7 + i)).toString('hex'));
    // LEEWAY.P1200.REFERENCE.REGRESSION

    const qualificationCases = [
      { headerHex: header, startNonce: 0, count: 8 },
      { headerHex: header, startNonce: 255, count: 8 },
      { headerHex: header, startNonce: 65535, count: 8 },
      { headerHex: header, startNonce: 0xfffffffc, count: 4 },
      { headerHex: '01'.repeat(80), startNonce: 0, count: 16 },
      { headerHex: 'a5'.repeat(80), startNonce: 4294967295, count: 1 }
    ];

    for (const c of qualificationCases) {
      const result = await factory.run({
        op: 'SHA256D_BATCH',
        ...c
      });

      assert.equal(result.referenceVerified, true);
      assert.equal(result.count, c.count);

      assert.equal(
        result.referenceMetrics.verifiedDigests,
        c.count
      );

      assert.ok(
        BigInt(result.referenceMetrics.elapsedNanoseconds) >= 0n
      );

      for (let i = 0; i < c.count; i++) {
        const expected = sha256d(
          headerWithNonce(c.headerHex, c.startNonce + i)
        ).toString('hex');

        assert.equal(
          result.digestsHex.slice(i * 64, (i + 1) * 64),
          expected
        );
      }
    }

    // Bitcoin genesis block known-answer test.

    const genesis = await factory.run({
      op: 'SHA256D_BATCH',
      headerHex: header,
      startNonce: 2083236893,
      count: 1
    });

    assert.equal(
      Buffer.from(genesis.digestsHex, 'hex')
        .reverse().toString('hex'),
      '000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f'
    );

    const calls = { acquire: 0, release: 0, approved: 0 };
    const pool = createCpuResourcePool({
      controller: { approve: async () => { calls.approved++; return true; } }, workerFactory: factory,
      memoryOwner: { acquire: async ({ resource }) => { calls.acquire++; return { leaseRef: 'LEASE-NATIVE-SHA256D-001', bytes: resource.bytes }; }, release: async () => { calls.release++; } },
      resourceProbe: () => ({ state: 'MEASURED', logicalCpus: 2, totalBytes: 1024 * 1024, freeBytes: 1024 * 1024 })
    });
    const result = await pool.submit({
      authorization: { subjectRef: 'TEST::native', tenantRef: 'TEST::native', approvalRef: 'APPR-NATIVE-001', capability: 'LEEWAY_CPU_SHA256D', correlationId: 'CORR-NATIVE-SHA256D-001' },
      task, resource: { resourceClass: 'CPU', logicalWorkers: 1, bytes: 80 + 4 * 32 }
    });
    assert.equal(result.state, 'EXECUTED_UNVERIFIED');
    assert.equal(result.output.referenceVerified, true);
    assert.equal(calls.acquire, 1);
    assert.equal(calls.release, 1);
    assert.equal(calls.approved, 1);
  } finally {
    if (prior === undefined) delete process.env.LEEWAY_LCE_SHA256D_BINARY; else process.env.LEEWAY_LCE_SHA256D_BINARY = prior;
    await rm(temp, { recursive: true, force: true });
  }
});
