/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.LCE.TESTS
TAG: LEEWAY.LCE.FORMULA_CONSUMER.TEST.V1
WHAT: Validate the canonical Formula consumer and exact replay verification.
WHY: Prevent Formula substitution, invented outputs and false replay claims.
WHO: Creator-authorized LeeWay engineering; synthetic client is TEST_ONLY.
WHERE: tests/virtual-gpu/lce-formula-consumer.test.mjs
WHEN: 2026-12-13.
LICENSE: MIT
ASSURANCE: Source-level tests; synthetic client never qualifies Formula execution.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {createFormulaConsumer, FORMULA_ID} from '../../contracts/lce-formula-consumer.mjs';

const matrix = () => Array.from({length: 16}, (_, i) =>
  Array.from({length: 6}, (_, j) => (i * 6 + j) % 70));
const request = () => ({adapterId: 'raw-base64-v1', caller: 'opencode-lce-test',
  traceId: 'trace-1', input: {matrix: matrix()}});
const provenance = () => ({source: 'contracts/consumer-contract.json@d261796',
  mapping: 'raw-base64-v1', authorization: 'OPC02_LCE_CONSUMER_DIAGNOSTIC'});
const canonicalResult = (overrides = {}) => ({formulaId: FORMULA_ID,
  adapterId: 'raw-base64-v1', inputHash: 'a'.repeat(64), resultHash: 'b'.repeat(64),
  decimalState: [4, 50, 63, 59, 48, 69], base64State: ['E', 'y', '/', '7', 'w', 'BF'],
  receiptPath: 'receipts/formula/test.json', evaluatedAt: '2026-12-13T20:00:00Z',
  traceId: 'trace-1', ...overrides});
const client = (overrides = {}) => ({
  health: async () => ({formula: FORMULA_ID, status: 'LEEWAY_FORMULA_V1_PASS',
    goldenVectorPass: true, specValid: true, adapterRegistryPass: true}),
  evaluate: async () => canonicalResult(),
  ...overrides
});

test('evaluation returns exact canonical evidence and no production claim', async () => {
  const consumer = createFormulaConsumer({client: client()});
  const result = await consumer.formulaEvaluate(request(), provenance());
  assert.equal(result.status, 'FORMULA_EVALUATED');
  assert.equal(result.formulaId, FORMULA_ID);
  assert.equal(result.inputHash, 'a'.repeat(64));
  assert.equal(result.resultHash, 'b'.repeat(64));
  assert.equal(result.productionAccepted, false);
});

test('sparse outer and inner matrices are rejected before evaluator invocation', async () => {
  let calls = 0;
  const guarded = createFormulaConsumer({client: {
    health: async () => ({}),
    evaluate: async () => { calls += 1; return canonicalResult(); }
  }});
  const sparseOuter = Array.from({length: 16}, () => Array.from({length: 6}, () => 1));
  delete sparseOuter[7];
  const sparseInner = Array.from({length: 16}, () => Array.from({length: 6}, () => 1));
  delete sparseInner[3][2];
  class InheritedRow extends Array {}
  InheritedRow.prototype[0] = 1;
  const inherited = Array.from({length: 16}, () => Array.from({length: 6}, () => 1));
  inherited[4] = new InheritedRow(6);
  for (const [name, bad] of [['outer', sparseOuter], ['inner', sparseInner], ['inherited', inherited]]) {
    await assert.rejects(guarded.formulaEvaluate({...request(), input: {matrix: bad}}, provenance()),
      /LCE_FORMULA_(ROW|MATRIX)_SPARSE/);
  }
  await assert.rejects(guarded.formulaEvaluate({...request(), input: {matrix: matrix().slice(0, 15)}}, provenance()),
    /LCE_FORMULA_MATRIX_SPARSE/);
  await assert.rejects(guarded.formulaEvaluate({...request(), input: {matrix: matrix().map(r => r.slice(0, 5))}}, provenance()),
    /LCE_FORMULA_ROW_SPARSE/);
  await assert.rejects(guarded.formulaEvaluate({...request(), input: {matrix: matrix().map(r => r.map(() => 70))}}, provenance()),
    /LCE_FORMULA_MATRIX_INVALID/);
  assert.equal(calls, 0);
});

test('replay verifies identical canonical evaluation', async () => {
  const consumer = createFormulaConsumer({client: client()});
  const first = await consumer.formulaEvaluate(request(), provenance());
  const replay = await consumer.formulaReplayVerify(request(), provenance(), first);
  assert.equal(replay.status, 'FORMULA_REPLAY_VERIFIED');
  assert.equal(replay.resultHash, first.resultHash);
});

test('changed result, input or provenance fails closed', async () => {
  const consumer = createFormulaConsumer({client: client()});
  const first = await consumer.formulaEvaluate(request(), provenance());
  const changed = createFormulaConsumer({client: client({
    evaluate: async () => canonicalResult({resultHash: 'c'.repeat(64)})})});
  await assert.rejects(changed.formulaReplayVerify(request(), provenance(), first),
    /LCE_FORMULA_REPLAY_MISMATCH/);
  await assert.rejects(consumer.formulaEvaluate({...request(), input: {matrix: [[1]]}}, provenance()),
    /LCE_FORMULA_MATRIX_SPARSE/);
  await assert.rejects(consumer.formulaEvaluate(request(), {source: 'x'}),
    /LCE_FORMULA_PROVENANCE_REQUIRED/);
});

test('missing canonical client is rejected', () => {
  assert.throws(() => createFormulaConsumer({}), /LCE_CANONICAL_FORMULA_CLIENT_UNBOUND/);
});
