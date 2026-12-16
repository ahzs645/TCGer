import { warpQuadToCard, type RgbaImage } from "./card-rectify";
import type { VideoQuad } from "./scan-types";
import { validQuad } from "./scanner-workflow";

/** Canvas conversion removes EXIF orientation metadata and bounds the uploaded pixels. */
export async function readCaptureCanvas(
  image: Blob,
  maxLongSide = 2400,
): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(image);
  try {
    const scale = Math.min(
      1,
      maxLongSide / Math.max(bitmap.width, bitmap.height),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context)
      throw new Error("This browser could not read the scanner photo.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    bitmap.close();
  }
}

export function captureCanvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("The scanner photo could not be encoded.")),
      "image/jpeg",
      0.92,
    ),
  );
}

/** Final captures use a single perspective transform, including user-edited corners. */
export function rectifyCapturePixels(
  image: RgbaImage,
  quad: VideoQuad,
): RgbaImage {
  if (!validQuad(quad))
    throw new Error(
      "Adjust the four corners so the card outline does not cross itself.",
    );
  const distance = (a: number, b: number) =>
    Math.hypot(quad[a].x - quad[b].x, quad[a].y - quad[b].y);
  const rawWidth = (distance(0, 1) + distance(3, 2)) / 2;
  const rawHeight = (distance(0, 3) + distance(1, 2)) / 2;
  const scale = Math.min(1, 1600 / Math.max(rawWidth, rawHeight));
  const result = warpQuadToCard(
    image,
    quad,
    Math.max(1, Math.round(rawWidth * scale)),
    Math.max(1, Math.round(rawHeight * scale)),
  );
  if (!result)
    throw new Error(
      "The card corners could not be rectified. Adjust them and try again.",
    );
  return result;
}

export function warpCaptureCanvas(
  source: HTMLCanvasElement,
  quad: VideoQuad,
): HTMLCanvasElement {
  const context = source.getContext("2d", { willReadFrequently: true });
  if (!context)
    throw new Error("This browser could not read the scanner photo.");
  const result = rectifyCapturePixels(
    context.getImageData(0, 0, source.width, source.height),
    quad,
  );
  const canvas = document.createElement("canvas");
  canvas.width = result.width;
  canvas.height = result.height;
  const output = canvas.getContext("2d");
  if (!output) throw new Error("This browser could not create the card crop.");
  const pixels = output.createImageData(result.width, result.height);
  pixels.data.set(result.data);
  output.putImageData(pixels, 0, 0);
  return canvas;
}
