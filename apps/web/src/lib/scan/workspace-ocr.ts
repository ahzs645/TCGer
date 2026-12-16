import { createWorker, OEM, PSM } from "tesseract.js";
import { cropFooterRegion, FOOTER_REGIONS } from "./collector-ocr";
import type { Game } from "./workspace-recognition";

// Pin executable bytes as well as the language data. Never load scripts
// specified by a catalog or delegate recognition to a CDN. The files are
// copied unmodified into public/ocr by scripts/sync-ocr-assets.mjs.
const ocrRoot = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/ocr`;
export const ocrAssets = [
  {
    url: `${ocrRoot}/worker.min.js`,
    sha: "aca1229639fc9907d86f96e825955a2b7c5716d17f3bc3acd71f9c7ab66181fc",
  },
  {
    url: `${ocrRoot}/tesseract-core-lstm.wasm.js`,
    sha: "8f04aa0cc81e7bde33f80e92fa01a7a665f0b4884d098acf5de9c7104a11dfaa",
  },
  {
    url: `${ocrRoot}/eng.traineddata`,
    sha: "5dc5d8d640a212c9d6184921ba103b186f50e0fed9ee716c53e6b312b400d747",
  },
];

export async function checkOcr(bytes: ArrayBuffer, sha: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (
    Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("") !== sha
  )
    throw new Error("Collector OCR assets failed SHA-256 verification.");
  return bytes;
}

export async function offlineText(
  canvas: HTMLCanvasElement,
  game: Game,
  assets: ArrayBuffer[],
  signal: AbortSignal,
  field: "footer" | "title",
) {
  const toScript = (bytes: ArrayBuffer) =>
    URL.createObjectURL(new Blob([bytes], { type: "text/javascript" }));
  const workerPath = toScript(assets[0]);
  const corePath = toScript(assets[1]);
  // Tesseract 5 initializes object languages with the byte array as the
  // language name. Use "eng" and put its appended filename in a fragment.
  const language = URL.createObjectURL(new Blob([assets[2]]));
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  let stopped = false;
  let timeout: ReturnType<typeof setTimeout>;
  let cancel: () => void;
  const stop = new Promise<never>((_, reject) => {
    cancel = () => reject(new Error("Collector OCR cancelled."));
    signal.addEventListener("abort", cancel, { once: true });
    timeout = setTimeout(
      () =>
        reject(
          new Error("Collector OCR timed out. Choose the printing manually."),
        ),
      15000,
    );
  });
  async function read() {
    signal.throwIfAborted();
    worker = await createWorker("eng", OEM.LSTM_ONLY, {
      langPath: language + "#",
      workerPath,
      corePath: corePath + "#core.js",
      workerBlobURL: false,
      cacheMethod: "none",
      gzip: false,
      errorHandler: () => {},
    });
    if (stopped) {
      await worker.terminate();
      return "";
    }
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
    const parts: string[] = [];
    const regions =
      field === "title"
        ? [{ top: 0.04, bottom: 0.1, left: 0.06, right: 0.77 }]
        : (FOOTER_REGIONS[game] ?? []);
    for (const region of regions) {
      signal.throwIfAborted();
      const footer = cropFooterRegion(
        canvas,
        region,
        Math.min(4, 1800 / canvas.width),
      );
      const { data } = await worker.recognize(footer);
      parts.push(data.text);
    }
    return parts.join(" ").trim();
  }
  try {
    return await Promise.race([stop, read()]);
  } finally {
    stopped = true;
    clearTimeout(timeout!);
    signal.removeEventListener("abort", cancel!);
    URL.revokeObjectURL(workerPath);
    URL.revokeObjectURL(corePath);
    URL.revokeObjectURL(language);
    await worker?.terminate();
  }
}
