/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.COMPUTATIONAL_ENGINE.PREFLIGHT.TEST
TAG: LEEWAY.LCE.PORTABLE.PREFLIGHT.TEST.V1
WHAT: Verify the provider preflight reports genuine LCE identity and remains non-authorizing.
WHY: Keep Windows and Linux qualification evidence separate from production admission.
WHO: Creator-authorized engineering contributors.
WHERE: tests/virtual-gpu/lce-provider-preflight.test.mjs
WHEN: Flagship Release 001.
HOW: Inspect the current native host without executing a workload.
LICENSE: MIT
*/

import test from 'node:test';
import assert from 'node:assert/strict';
import {describeLceProvider} from '../../sdk/lce-provider-preflight.mjs';

test('native preflight preserves identity and does not mint authority', () => {
    const result = describeLceProvider('LCE-NATIVE-PREFLIGHT');

    assert.equal(result.manufacturer, 'LeeWay Industries');
    assert.equal(result.productName, 'LeeWay Computational Engine');
    assert.equal(result.serviceId, 'leeway.gpu.service');
    assert.match(result.platform, /^(WINDOWS|LINUX)$/);
    assert.equal(result.requiredCanonicalHostOperations.length, 17);
    assert.equal(result.qualification.executionAuthorized, false);
    assert.equal(result.qualification.productionAccepted, false);
    assert.equal(result.qualification.saladProviderAdmission, 'NOT_ESTABLISHED');
});

test('invalid instance identity fails closed', () => {
    assert.throws(
        () => describeLceProvider('../untrusted'),
        /INVALID_INSTANCE_ID/
    );
});
