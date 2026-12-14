/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.COMPUTATIONAL_ENGINE.PREFLIGHT
TAG: LEEWAY.LCE.PORTABLE.PREFLIGHT.CLI.V1
5WH:
WHAT = Run existing LCE provider observations on a native Node host.
WHY = Validate Windows and Linux preflight portability.
WHO = Creator-authorized engineering contributors.
WHERE = scripts/lce-provider-preflight-cli.mjs
WHEN = Flagship Release 001.
HOW = Reuse existing provider preflight interface.
LICENSE: MIT
*/

import {
    describeLceProvider
} from '../sdk/lce-provider-preflight.mjs';

const instanceId = process.argv[2];

console.log(JSON.stringify(
    describeLceProvider(instanceId),
    null,
    2
));