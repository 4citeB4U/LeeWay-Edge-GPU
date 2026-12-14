/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.EVIDENCE.CANONICALIZATION
TAG: LEEWAY.CANONICAL_EVIDENCE_BYTES.V1
WHAT: Deterministic recursive canonical JSON for complete LCE evidence preservation.
WHY: Replacer-array stringify silently discards nested objects before hashing and custody.
WHO: Creator-authorized LeeWay engineering; compatible with canonical Continuum storage.
WHERE: contracts/leeway-canonical-evidence.mjs
WHEN: 2026-12-13.
HOW: Recursive traversal, sorted object keys, ordered arrays, finite numbers, reject ambiguity.
LICENSE: MIT
ASSURANCE: Serialization utility only; no authority or receipt issuance.
*/
const fail = code => { const e = new Error(code); e.code = code; throw e; };
// Capture intrinsics at module load: a compromised global Array/JSON method
// must not change canonical bytes or hash inputs.
const join = Array.prototype.join;
const sort = Array.prototype.sort;
const keysOf = Object.keys;
const stringify = JSON.stringify;

/** Byte-compatible with Continuum sqlite-provider canonicalJson for supported JSON values. */
export function canonicalEvidence(value, ancestors = new Set(), depth = 0) {
  if (depth > 64) fail('LCE_EVIDENCE_DEPTH_INVALID');
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail('LCE_EVIDENCE_NUMBER_INVALID');
    return stringify(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    if (ancestors.has(value)) fail('LCE_EVIDENCE_CYCLE_INVALID');
    // Input-controlled subclasses may override map/iteration and emit invalid
    // bytes. Only the intrinsic Array prototype is accepted.
    if (Object.getPrototypeOf(value) !== Array.prototype) fail('LCE_EVIDENCE_PROTOTYPE_INVALID');
    const own = Object.prototype.hasOwnProperty;
    const parts = [];
    for (let index = 0; index < value.length; index += 1) {
      if (!own.call(value, index)) fail('LCE_EVIDENCE_SPARSE_ARRAY_INVALID');
      const descriptor = Object.getOwnPropertyDescriptor(value, index);
      if (descriptor.get || descriptor.set) fail('LCE_EVIDENCE_ACCESSOR_INVALID');
      parts.push(canonicalEvidence(value[index], ancestors, depth + 1));
    }
    for (const name of Object.getOwnPropertyNames(value)) {
      if (name === 'length') continue;
      const index = Number(name);
      if (!Number.isSafeInteger(index) || index < 0 || index >= 4294967295 ||
          String(index) !== name || !own.call(value, name)) {
        fail('LCE_EVIDENCE_ARRAY_PROPERTY_INVALID');
      } else {
        const descriptor = Object.getOwnPropertyDescriptor(value, name);
        if (descriptor.get || descriptor.set) fail('LCE_EVIDENCE_ACCESSOR_INVALID');
      }
    }
    if (Object.getOwnPropertySymbols(value).length > 0) {
      fail('LCE_EVIDENCE_ARRAY_PROPERTY_INVALID');
    }
    ancestors.add(value);
    const encoded = '[' + join.call(parts, ',') + ']';
    ancestors.delete(value);
    return encoded;
  }
  if (value === undefined || (typeof value !== 'object' && typeof value !== 'function')) {
    fail('LCE_EVIDENCE_VALUE_UNSUPPORTED');
  }
  const proto = Object.getPrototypeOf(value);
  if (proto === Object.prototype || proto === null) {
    if (ancestors.has(value)) fail('LCE_EVIDENCE_CYCLE_INVALID');
    for (const name of Object.getOwnPropertyNames(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, name);
      if (!descriptor.enumerable || descriptor.get || descriptor.set) {
        fail('LCE_EVIDENCE_OBJECT_PROPERTY_INVALID');
      }
    }
    if (Object.getOwnPropertySymbols(value).length > 0) {
      fail('LCE_EVIDENCE_OBJECT_PROPERTY_INVALID');
    }
    ancestors.add(value);
    const objectKeys = keysOf(value);
    sort.call(objectKeys);
    const parts = [];
    for (const key of objectKeys) {
      parts.push(stringify(key) + ':' + canonicalEvidence(value[key], ancestors, depth + 1));
    }
    const encoded = '{' + join.call(parts, ',') + '}';
    ancestors.delete(value);
    return encoded;
  }
  fail('LCE_EVIDENCE_VALUE_UNSUPPORTED');
}

export function canonicalEvidenceBytes(value) {
  return Buffer.from(canonicalEvidence(value), 'utf8');
}
