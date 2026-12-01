import {parentPort, workerData} from 'node:worker_threads';
import {createHash} from 'node:crypto';

const header = Buffer.from(workerData.headerHex, 'hex');
const iterations = workerData.iterations;
const startNonce = workerData.startNonce;
const started = process.hrtime.bigint();
let digest = null;

for (let index = 0; index < iterations; index++) {
  header.writeUInt32LE((startNonce + index) >>> 0, 76);
  const first = createHash('sha256').update(header).digest();
  digest = createHash('sha256').update(first).digest();
}

const elapsedNanoseconds = Number(process.hrtime.bigint() - started);
parentPort.postMessage({
  hashes: iterations,
  elapsedNanoseconds,
  lastDigestHex: digest?.toString('hex') ?? null
});
