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

/** Byte-compatible with Continuum sqlite-provider canonicalJson for supported JSON values. */
export function canonicalEvidence(value, ancestors = new Set()) {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail('LCE_EVIDENCE_NUMBER_INVALID');
    return JSON.stringify(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    if (ancestors.has(value)) fail('LCE_EVIDENCE_CYCLE_INVALID');
    // Holes and extra properties are not part of the canonical JSON contract:
    // `.map().join()` silently emits invalid JSON for sparse arrays ("[,1]").
    for (let index = 0; index < value.length; index += 1) {
      if (!(index in value)) fail('LCE_EVIDENCE_SPARSE_ARRAY_INVALID');
    }
    if (Object.keys(value).some(key => !/^(0|[1-9][0-9]*)$/.test(key))) {
      fail('LCE_EVIDENCE_ARRAY_PROPERTY_INVALID');
    }
    ancestors.add(value);
    const encoded = '[' + value.map(item => canonicalEvidence(item, ancestors)).join(',') + ']';
    ancestors.delete(value);
    return encoded;
  }
  if (value === undefined || (typeof value !== 'object' && typeof value !== 'function')) {
    fail('LCE_EVIDENCE_VALUE_UNSUPPORTED');
  }
  const proto = Object.getPrototypeOf(value);
  if (proto === Object.prototype || proto === null) {
    if (ancestors.has(value)) fail('LCE_EVIDENCE_CYCLE_INVALID');
    ancestors.add(value);
    const encoded = '{' + Object.keys(value).sort().map(key =>
      JSON.stringify(key) + ':' + canonicalEvidence(value[key], ancestors)).join(',') + '}';
    ancestors.delete(value);
    return encoded;
  }
  fail('LCE_EVIDENCE_VALUE_UNSUPPORTED');
}

export function canonicalEvidenceBytes(value) {
  return Buffer.from(canonicalEvidence(value), 'utf8');
}
