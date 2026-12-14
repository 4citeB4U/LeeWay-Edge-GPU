/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.LCE.FORMULA_CONSUMER
TAG: LEEWAY.LCE.FORMULA_CONSUMER.V1
WHAT: LCE consumer bindings for canonical Formula evaluation and replay verification.
WHY: Reuse the original authority client; never embed or replace Formula mathematics.
WHO: Creator-authorized LeeWay engineering; Formula authority owns implementation and receipts.
WHERE: contracts/lce-formula-consumer.mjs
WHEN: 2026-12-13.
HOW: Canonical request schema, provenance, exact hash comparison on replay, fail closed.
LICENSE: MIT
ASSURANCE: Consumer adapter only; no Formula result or receipt is generated here.
*/
import {createHash} from 'node:crypto';

const fail = code => { const e = new Error(code); e.code = code; throw e; };
const join = Array.prototype.join;
export const FORMULA_ID = 'LEEWAY-FORMULA-v1.0';
export const SUPPORTED_ADAPTERS = Object.freeze(['raw-base64-v1', 'runtime-state-v1']);

function validateOwnArray(value, expectedLength, sparseCode, propertyCode) {
  const own = Object.prototype.hasOwnProperty;
  if (!Array.isArray(value) || value.length !== expectedLength) fail(sparseCode);
  if (Object.getPrototypeOf(value) !== Array.prototype) fail(propertyCode);
  for (let index = 0; index < value.length; index += 1) {
    if (!own.call(value, index)) fail(sparseCode);
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (descriptor.get || descriptor.set) fail(propertyCode);
  }
  for (const name of Object.getOwnPropertyNames(value)) {
    if (name === 'length') continue;
    const index = Number(name);
    if (!Number.isSafeInteger(index) || index < 0 || index >= 4294967295 ||
        String(index) !== name) {
      fail(propertyCode);
    }
  }
  if (Object.getOwnPropertySymbols(value).length > 0) fail(propertyCode);
  return true;
}

/** Exact original Formula v1 encoding: row.join(',') lines joined by '\n', SHA-256. */
export function canonicalInputHash(matrix) {
  const rows = [];
  for (let r = 0; r < 16; r += 1) {
    const row = matrix[r];
    validateOwnArray(row, 6, 'LCE_FORMULA_ROW_SPARSE', 'LCE_FORMULA_MATRIX_PROPERTY_INVALID');
    const cells = [];
    for (let c = 0; c < 6; c += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(row, c);
      if (descriptor.get || descriptor.set) fail('LCE_FORMULA_MATRIX_ACCESSOR_INVALID');
      const value = row[c];
      if (!Number.isInteger(value) || value < 0 || value > 69) fail('LCE_FORMULA_MATRIX_INVALID');
      cells.push(String(value));
    }
    rows.push(join.call(cells, ','));
  }
  return createHash('sha256').update(join.call(rows, '\n'), 'utf8').digest('hex');
}

function validateRequest(request) {
  if (!request || typeof request !== 'object' || !request.input) fail('LCE_FORMULA_INPUT_REQUIRED');
  if (!SUPPORTED_ADAPTERS.includes(request.adapterId)) fail('LCE_FORMULA_ADAPTER_UNSUPPORTED');
  const matrix = request.input.matrix;
  validateOwnArray(matrix, 16, 'LCE_FORMULA_MATRIX_SPARSE', 'LCE_FORMULA_MATRIX_PROPERTY_INVALID');
  for (const key of ['caller', 'traceId']) {
    if (request[key] !== undefined && typeof request[key] !== 'string') fail(`LCE_FORMULA_${key}_INVALID`);
  }
  return canonicalInputHash(matrix);
}

function validateResult(result, request, expectedInputHash) {
  if (result?.inputHash !== expectedInputHash) fail('LCE_FORMULA_INPUT_HASH_MISMATCH');
  if (!result || result.formulaId !== FORMULA_ID || result.adapterId !== request.adapterId ||
      !['inputHash', 'resultHash', 'receiptPath', 'evaluatedAt'].every(key =>
        typeof result[key] === 'string' && result[key].length > 0) ||
      !Array.isArray(result.decimalState) || result.decimalState.length !== 6 ||
      !result.decimalState.every(v => Number.isInteger(v) && v >= 0 && v <= 69) ||
      !Array.isArray(result.base64State) || result.base64State.length !== 6 ||
      !result.base64State.every(v => typeof v === 'string')) {
    fail('LCE_FORMULA_RESULT_EVIDENCE_INVALID');
  }
  return result;
}

export function createFormulaConsumer({client, traceId} = {}) {
  if (!client || typeof client.evaluate !== 'function' || typeof client.health !== 'function') {
    fail('LCE_CANONICAL_FORMULA_CLIENT_UNBOUND');
  }

  async function formulaEvaluate(request, provenance) {
    const expectedInputHash = validateRequest(request);
    if (!provenance || !['source', 'mapping', 'authorization'].every(key =>
      typeof provenance[key] === 'string' && provenance[key].trim())) {
      fail('LCE_FORMULA_PROVENANCE_REQUIRED');
    }
    const diagnostic = await client.health();
    const response = await client.evaluate({...request, traceId: request.traceId ?? traceId}, provenance);
    // The canonical portable client wraps authoritative evidence under `result`.
    const evidence = response?.result && typeof response.result === 'object' ? response.result : response;
    const result = validateResult(evidence, request, expectedInputHash);
    return Object.freeze({status: 'FORMULA_EVALUATED', formulaId: FORMULA_ID,
      adapterId: request.adapterId, traceId: result.traceId ?? request.traceId ?? traceId,
      inputHash: result.inputHash, resultHash: result.resultHash,
      decimalState: result.decimalState, base64State: result.base64State,
      receiptPath: result.receiptPath, evaluatedAt: result.evaluatedAt,
      inputProvenance: {...provenance}, diagnostic, productionAccepted: false});
  }

  async function formulaReplayVerify(request, provenance, first) {
    const expectedInputHash = validateRequest(request);
    if (!first || typeof first.inputHash !== 'string' || typeof first.resultHash !== 'string') {
      fail('LCE_FORMULA_REPLAY_BASELINE_INVALID');
    }
    if (first.inputHash !== expectedInputHash) fail('LCE_FORMULA_REPLAY_INPUT_MISMATCH');
    if (first.adapterId && first.adapterId !== request.adapterId) {
      fail('LCE_FORMULA_REPLAY_ADAPTER_MISMATCH');
    }
    const replay = await formulaEvaluate(request, provenance);
    if (replay.inputHash !== first.inputHash || replay.resultHash !== first.resultHash ||
        replay.formulaId !== first.formulaId ||
        JSON.stringify(replay.decimalState) !== JSON.stringify(first.decimalState) ||
        JSON.stringify(replay.base64State) !== JSON.stringify(first.base64State)) {
      fail('LCE_FORMULA_REPLAY_MISMATCH');
    }
    return Object.freeze({status: 'FORMULA_REPLAY_VERIFIED', inputHash: replay.inputHash,
      resultHash: replay.resultHash, traceId: replay.traceId, productionAccepted: false});
  }

  return Object.freeze({schema: 'leeway.lce.formula-consumer.v1',
    operations: Object.freeze(['formulaEvaluate', 'formulaReplayVerify']),
    formulaEvaluate, formulaReplayVerify});
}
