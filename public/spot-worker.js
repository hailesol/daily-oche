// Runs the Knurl dart model off the main thread, so the page never freezes. Photos are not sent anywhere from here.
import * as ort from './vendor/ort.wasm.min.mjs';
ort.env.wasm.wasmPaths = new URL('./vendor/', import.meta.url).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
let ready;
const load = () => ready ??= ort.InferenceSession.create(new URL('./vendor/knurl-darts-0.3.0.onnx', import.meta.url).href, { executionProviders: ['wasm'] }).catch(e => { ready = undefined; throw e; });
self.onmessage = async ({ data: { id, pixels } }) => {
  try {
    const net = await load(); if (!pixels) return self.postMessage({ id });
    const n = 640 * 640, x = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = pixels[i * 4 + c] / 255;
    const out = await net.run({ image: new ort.Tensor('float32', x, [1, 3, 640, 640]) });
    self.postMessage({ id, peaks: out.peaks.data, offsets: out.offsets.data });
  } catch (e) { self.postMessage({ id, error: String(e) }); }
};
