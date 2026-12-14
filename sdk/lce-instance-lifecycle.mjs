/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.COMPUTATIONAL_ENGINE.INSTANCE
TAG: LEEWAY.LCE.INSTANCE.LIFECYCLE.V1
5WH:
WHAT = Independent instance lifecycle for existing LCE compute.
WHY = Isolate execution state and prevent lifecycle conflicts.
WHO = Creator-authorized engineering contributors.
WHERE = sdk/lce-instance-lifecycle.mjs
WHEN = Flagship Release 001.
HOW = Reuse canonical governed software compute.
LICENSE: MIT
ASSURANCE: Trusted startup composition required.
No independent authority or production certificate is issued.
*/

import {
    createGovernedSoftwareCompute,
    REQUIRED_HOST_OPERATIONS
} from '../core/governed-software-compute.mjs';

import {
    describeLceProvider
} from './lce-provider-preflight.mjs';

export function createLceInstance({instanceId, host} = {}) {

    if (
        typeof instanceId !== 'string' ||
        !/^LCE-[A-Z0-9-]{1,64}$/.test(instanceId)
    ) {
        throw Error('LCE_INSTANCE_ID_INVALID');
    }

    if (!host || typeof host !== 'object') {
        throw Error('LCE_CANONICAL_HOST_REQUIRED');
    }

    for (const operation of REQUIRED_HOST_OPERATIONS) {
        if (typeof host[operation] !== 'function') {
            throw Error('LCE_HOST_OPERATION_MISSING:' + operation);
        }
    }

    // Host must be supplied by trusted Runtime composition
    // and scoped to this instance, never by workload JSON.
    const engine = createGovernedSoftwareCompute(host);

    let state = 'READY';
    let active = null;
    let controller = null;
    let closeRequested = false;
    let completed = 0;
    let failed = 0;
    let lastFailureCode = null;

    function status() {
        return Object.freeze({
            instanceId,
            state,
            activeRequest: active !== null,
            completed,
            failed,
            lastFailureCode,
            requiresReconciliation: state === 'QUARANTINED',
            canonicalHostInterfacePresent: true,
            productionAccepted: false
        });
    }

    async function execute(request, options = {}) {

        if (state === 'QUARANTINED') {
            throw Error('LCE_INSTANCE_RECONCILIATION_REQUIRED');
        }

        if (state === 'CLOSED' || state === 'DRAINING') {
            throw Error('LCE_INSTANCE_NOT_ACCEPTING_WORK');
        }

        if (state === 'RUNNING' || active !== null) {
            throw Error('LCE_INSTANCE_BUSY');
        }

        if (options.signal?.aborted) {
            throw Error('LCE_REQUEST_CANCELLED');
        }

        const timeoutMs = options.timeoutMs ?? 30000;

        if (
            !Number.isSafeInteger(timeoutMs) ||
            timeoutMs < 1 ||
            timeoutMs > 2147483647
        ) {
            throw Error('LCE_INVALID_EXECUTION_DEADLINE');
        }

        controller = new AbortController();

        const signal = options.signal
            ? AbortSignal.any([
                controller.signal,
                options.signal
              ])
            : controller.signal;

        state = 'RUNNING';

        try {
            // All execution remains governed by the
            // original Runtime/Formula/Veritas chain.
            active = Promise.resolve().then(() =>
                engine.execute(request, {
                    signal,
                    timeoutMs
                })
            );

            const result = await active;

            completed++;

            return result;

        } catch (error) {

            failed++;

            const code = error?.code ?? error?.message;

            lastFailureCode =
                typeof code === 'string' &&
                /^[A-Z0-9_:-]{1,160}$/.test(code)
                    ? code
                    : 'LCE_EXECUTION_FAILURE';

            // An owner-requested close is an orderly lifecycle transition.
            // Every other execution failure remains quarantined until an
            // authenticated Runtime reconciles it.
            state = closeRequested && controller?.signal.aborted
                ? 'DRAINING'
                : 'QUARANTINED';

            throw error;

        } finally {

            active = null;
            controller = null;

            if (state !== 'QUARANTINED') {
                if (state === 'DRAINING') {
                    state = 'CLOSED';
                } else {
                    state = 'READY';
                }
            }
        }
    }

    function cancel() {
        if (!controller) return false;

        controller.abort();
        return true;
    }

    async function close() {

        if (state === 'CLOSED') return status();

        if (state === 'QUARANTINED') {
            return status();
        }

        state = 'DRAINING';
        closeRequested = true;

        const pending = active;

        if (pending) {
            cancel();

            // Allow canonical cleanup to finish.
            // Never claim forced termination or release.
            try {
                await pending;
            } catch {
                // Execution failure is retained by execute().
            }
        }

        if (state !== 'QUARANTINED') {
            state = 'CLOSED';
        }

        closeRequested = false;

        return status();
    }

    return Object.freeze({
        instanceId,
        status,
        execute,
        cancel,
        close,
        describe: () => describeLceProvider(instanceId)
    });
}
