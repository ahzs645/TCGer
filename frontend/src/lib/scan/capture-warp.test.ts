import assert from "node:assert/strict";
import { test } from "node:test";
import { rectifyCapturePixels } from "./capture-warp";
import type { VideoQuad } from "./scan-types";

function coordinateImage() {
  const width = 101,
    height = 101;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      data[offset] = x * 2;
      data[offset + 1] = y * 2;
      data[offset + 3] = 255;
    }
  return { data, width, height };
}

test("a trapezoid uses the projective center rather than a two-triangle affine approximation", () => {
  const quad: VideoQuad = [
    { x: 10, y: 10 },
    { x: 90, y: 10 },
    { x: 70, y: 90 },
    { x: 30, y: 90 },
  ];
  const result = rectifyCapturePixels(coordinateImage(), quad);
  const pixel =
    (Math.floor(result.height / 2) * result.width +
      Math.floor(result.width / 2)) *
    4;
  assert.equal(result.data[pixel], 100);
  // The true perspective midpoint is y=63 1/3; affine triangles give y=50.
  assert.ok(Math.abs(result.data[pixel + 1] - 127) <= 2);
});

test("cyclic manual corner rotation changes the printed crop orientation without redetecting", () => {
  const quad: VideoQuad = [
    { x: 10, y: 10 },
    { x: 90, y: 10 },
    { x: 90, y: 90 },
    { x: 10, y: 90 },
  ];
  const result = rectifyCapturePixels(coordinateImage(), [
    quad[2],
    quad[3],
    quad[0],
    quad[1],
  ]);
  assert.deepEqual([...result.data.slice(0, 3)], [180, 180, 0]);
});

test("crossed user corners are rejected instead of producing a misleading crop", () => {
  const crossed: VideoQuad = [
    { x: 10, y: 10 },
    { x: 90, y: 90 },
    { x: 90, y: 10 },
    { x: 10, y: 90 },
  ];
  assert.throws(
    () => rectifyCapturePixels(coordinateImage(), crossed),
    /does not cross/,
  );
});
