/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.COMPUTATIONAL_ENGINE.INSTANCE.TEST
TAG: LEEWAY.LCE.INSTANCE.LIFECYCLE.TEST.V1
5WH:
WHAT = Verify lifecycle isolation and fail-closed bindings.
WHY = Protect independent instance state.
WHO = Creator-authorized engineering contributors.
WHERE = tests/virtual-gpu/lce-instance-lifecycle.test.mjs
WHEN = Flagship Release 001.
HOW = Bounded non-computational contract checks.
LICENSE: MIT
*/

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createLceInstance
} from '../../sdk/lce-instance-lifecycle.mjs';

import {
    REQUIRED_HOST_OPERATIONS
} from '../../core/governed-software-compute.mjs';

// Deliberately non-executing fixture.
// No fabricated grants, receipts or successful computation.
const fixtureHost = () => Object.fromEntries(
    REQUIRED_HOST_OPERATIONS.map(operation => [
        operation,
        () => { throw Error('FIXTURE_EXECUTION_FORBIDDEN'); }
    ])
);

test('missing canonical bindings fail closed', () => {

    assert.throws(
        () => createLceInstance({
            instanceId: 'LCE-001'
        }),
        /LCE_CANONICAL_HOST_REQUIRED/
    );

    assert.throws(
        () => createLceInstance({
            instanceId: 'LCE-001',
            host: {}
        }),
        /LCE_HOST_OPERATION_MISSING/
    );
});

test('independent lifecycle and shutdown isolation', async () => {

    const creator = createLceInstance({
        instanceId: 'LCE-CREATOR',
        host: fixtureHost()
    });

    const external = createLceInstance({
        instanceId: 'LCE-001',
        host: fixtureHost()
    });

    assert.equal(creator.status().state, 'READY');
    assert.equal(external.status().state, 'READY');

    await external.close();

    assert.equal(external.status().state, 'CLOSED');
    assert.equal(creator.status().state, 'READY');

    await assert.rejects(
        () => external.execute({}),
        /LCE_INSTANCE_NOT_ACCEPTING_WORK/
    );

    assert.equal(creator.status().completed, 0);
    assert.equal(external.status().completed, 0);

    await creator.close();
});

test('unresolved execution failure is quarantined', async () => {
    const instance = createLceInstance({
        instanceId: 'LCE-FAILURE',
        host: fixtureHost()
    });

    await assert.rejects(
        () => instance.execute({}),
        /G23_REQUEST_OR_SOURCE_PIN_INVALID/
    );

    assert.equal(instance.status().state, 'QUARANTINED');
    assert.equal(instance.status().requiresReconciliation, true);
    assert.equal(instance.status().failed, 1);

    await assert.rejects(
        () => instance.execute({}),
        /LCE_INSTANCE_RECONCILIATION_REQUIRED/
    );
});
