/* Cloud-only graph probe. Python owns the exact production pre/postprocessing. */
"use strict";

window.graphProbe = {
  sessions: new Map(),
  async initialize() {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmPaths = "/ort/";
    const environment = {
      userAgent: navigator.userAgent,
      crossOriginIsolated: globalThis.crossOriginIsolated,
      wasmThreads: 1,
      webgpuApi: Boolean(navigator.gpu),
      webgpuAdapter: false,
      webgpuInference: "not exercised: CPU cloud worker",
    };
    if (navigator.gpu) {
      try {
        const adapter = await Promise.race([
          navigator.gpu.requestAdapter(),
          new Promise((resolve) => setTimeout(() => resolve(null), 3000)),
        ]);
        environment.webgpuAdapter = Boolean(adapter);
      } catch (error) {
        environment.webgpuError = String(error).slice(0, 300);
      }
    }
    return environment;
  },
  async load({ name, url }) {
    const started = performance.now();
    const session = await ort.InferenceSession.create(url, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
    this.sessions.set(name, session);
    return {
      loadMs: performance.now() - started,
      inputNames: session.inputNames,
      outputNames: session.outputNames,
    };
  },
  async run({ name, inputName, url, shape }) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Input fetch failed: ${response.status}`);
    const buffer = await response.arrayBuffer();
    const input = new ort.Tensor("float32", new Float32Array(buffer), shape);
    const started = performance.now();
    const values = await this.sessions.get(name).run({ [inputName]: input });
    const inferenceMs = performance.now() - started;
    const outputs = {};
    for (const [key, tensor] of Object.entries(values)) {
      if (tensor.type !== "float32") throw new Error(`Unexpected output type ${tensor.type}`);
      const bytes = new Uint8Array(tensor.data.buffer, tensor.data.byteOffset, tensor.data.byteLength);
      const pieces = [];
      for (let i = 0; i < bytes.length; i += 32768) {
        pieces.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
      }
      // Returned only to Python in the same worker; never emitted in a receipt.
      outputs[key] = { shape: tensor.dims, base64: btoa(pieces.join("")) };
      tensor.dispose();
    }
    input.dispose();
    return { inferenceMs, outputs };
  },
  async release() {
    for (const session of this.sessions.values()) await session.release();
    this.sessions.clear();
  },
};
