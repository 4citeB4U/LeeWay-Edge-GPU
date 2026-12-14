/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.COMPUTATIONAL_ENGINE.PROVIDER
TAG: LEEWAY.LCE.PROVIDER.PREFLIGHT.V1
5WH:
WHAT = Expose authentic LCE identity and host telemetry.
WHY = Prepare authorized external qualification.
WHO = Creator-authorized LeeWay engineering.
WHERE = sdk/lce-provider-preflight.mjs
WHEN = Flagship Release 001.
HOW = Reuse existing identity and compute contracts.
LICENSE: MIT
ASSURANCE: Preflight only, not execution authorization.
*/

import os from 'node:os';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

import {
    LEEWAY_GPU_PRODUCT,
    normalizeGpuPlatform
} from '../contracts/gpu-platform-contract.mjs';

import {
    SOFTWARE_CAPABILITY,
    REQUIRED_HOST_OPERATIONS
} from '../core/governed-software-compute.mjs';

const hash = relative => createHash('sha256')
    .update(readFileSync(new URL(relative, import.meta.url)))
    .digest('hex');

export function describeLceProvider(instanceId) {

    if (!/^LCE-[A-Z0-9-]{1,64}$/.test(instanceId ?? '')) {
        throw new Error('INVALID_INSTANCE_ID');
    }

    const platform = normalizeGpuPlatform(os.platform());

    if (!['WINDOWS', 'LINUX'].includes(platform)) {
        throw new Error('PILOT_PLATFORM_UNSUPPORTED');
    }

    return Object.freeze({
        schema: 'leeway.lce.provider-preflight.v1',
        manufacturer: 'LeeWay Industries',
        productName: LEEWAY_GPU_PRODUCT.productName,
        serviceId: LEEWAY_GPU_PRODUCT.serviceId,
        instanceId,
        platform,
        architecture: 'SOFTWARE_DEFINED_COMPUTATION',
        targetBackend: 'LEEWAY_SOFTWARE_HOST_CPU',
        capability: SOFTWARE_CAPABILITY,

        hostObservation: {
            logicalCpuCount: os.cpus().length,
            availableParallelism: os.availableParallelism(),
            totalHostMemoryBytes: os.totalmem(),
            freeHostMemoryBytes: os.freemem(),
            measuredAtUtc: new Date().toISOString(),
            scope: 'HOST_RESOURCES_NOT_INSTANCE_ENTITLEMENT'
        },

        sourceIdentity: {
            engineSha256:
                hash('../core/governed-software-compute.mjs'),
            workerSha256:
                hash('../fallback/node-cpu.engine.mjs'),
            formulaBindingSha256:
                hash('../core/canonical-formula-software-observation.mjs'),
            policySha256:
                hash('../core/software-workload-policy-candidate.mjs')
        },

        requiredCanonicalHostOperations: [
            ...REQUIRED_HOST_OPERATIONS
        ],

        qualification: {
            measuredTeraflops: null,
            qualifiedInstanceCapacityBytes: null,
            independentInstanceExecution: 'NOT_ASSESSED',
            independentVeritas: 'REQUIRED',
            saladProviderAdmission: 'NOT_ESTABLISHED',
            executionAuthorized: false,
            productionAccepted: false
        }
    });
}