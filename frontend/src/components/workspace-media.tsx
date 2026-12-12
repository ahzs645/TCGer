"use client";
import { useEffect, useRef } from "react";
import type { CameraProps, WorkspaceIO } from "@tcg/client-ui/toolkit";
import type { Photo, Quad } from "@tcg/client-runtime/operations";
import {
  readCaptureCanvas,
  captureCanvasBlob,
  warpCaptureCanvas,
} from "@/lib/scan/capture-warp";

async function photo(canvas: HTMLCanvasElement): Promise<Photo> {
  const file = new File([await captureCanvasBlob(canvas)], "capture.jpg", {
    type: "image/jpeg",
  });
  return {
    file,
    width: canvas.width,
    height: canvas.height,
    uri: canvas.toDataURL("image/jpeg", 0.92),
  };
}
function choose(accept: string, multiple = false) {
  return new Promise<File[]>((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = multiple;
    input.accept = accept;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.oncancel = () => resolve([]);
    input.click();
  });
}
function Camera({ torch, capture, onPhoto, fail }: CameraProps) {
  const video = useRef<HTMLVideoElement>(null),
    last = useRef(capture);
  const callbacks = useRef({ fail, onPhoto });
  useEffect(() => {
    callbacks.current = { fail, onPhoto };
  });
  useEffect(() => {
    let live = true;
    let camera: MediaStream | undefined;
    const stop = () => camera?.getTracks().forEach((t) => t.stop());
    async function start() {
      camera = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      if (!live || !video.current) {
        stop();
        return;
      }
      video.current.srcObject = camera;
      await video.current.play();
    }
    start().catch((e) => {
      if (live) callbacks.current.fail(String(e));
    });
    return () => {
      live = false;
      stop();
    };
  }, []);
  useEffect(() => {
    const track = (
      video.current?.srcObject as MediaStream | null
    )?.getVideoTracks()[0];
    if (!track) return;
    if (torch && !("torch" in track.getCapabilities())) {
      callbacks.current.fail("This camera has no torch control.");
      return;
    }
    void track
      .applyConstraints({ advanced: [{ torch } as MediaTrackConstraintSet] })
      .catch((e) => callbacks.current.fail(String(e)));
  }, [torch]);
  useEffect(() => {
    if (last.current === capture) return;
    last.current = capture;
    const v = video.current;
    if (!v?.videoWidth) {
      callbacks.current.fail("Wait for camera preview.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext("2d")!.drawImage(v, 0, 0);
    let live = true;
    photo(canvas).then(
      (value) => {
        if (live) callbacks.current.onPhoto(value);
      },
      (e) => {
        if (live) callbacks.current.fail(String(e));
      },
    );
    return () => {
      live = false;
    };
  }, [capture]);
  return (
    <video
      ref={video}
      muted
      playsInline
      style={{ width: "100%", maxHeight: 370 }}
    />
  );
}
function database<T>(key: string, value?: string) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open("tcger-workspace", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("files");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(
        "files",
        value === undefined ? "readonly" : "readwrite",
      );
      const store = tx.objectStore("files");
      const action =
        value === undefined ? store.get(key) : store.put(value, key);
      tx.oncomplete = () => {
        db.close();
        resolve(action.result ?? null);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}
export const browserMedia: WorkspaceIO = {
  id: () => crypto.randomUUID(),
  store: {
    read: (key) => database<string | null>(key),
    write: (key, value) => database<void>(key, value),
  },
  camera: Camera,
  async photos(many) {
    const selected = await choose("image/*", many);
    if (selected.length > 25) throw new Error("Choose up to 25 photos.");
    const result = [];
    for (const file of selected)
      result.push(await photo(await readCaptureCanvas(file)));
    return result;
  },
  async decode(uri) {
    return photo(await readCaptureCanvas(await (await fetch(uri)).blob()));
  },
  async encode(source) {
    return source.uri;
  },
  async rotate(source, degrees) {
    const input = await readCaptureCanvas(source.file);
    const target = document.createElement("canvas");
    target.width = degrees % 180 ? input.height : input.width;
    target.height = degrees % 180 ? input.width : input.height;
    const ctx = target.getContext("2d")!;
    ctx.translate(target.width / 2, target.height / 2);
    ctx.rotate(degrees * Math.PI / 180);
    ctx.drawImage(input, -input.width / 2, -input.height / 2);
    return photo(target);
  },
  async crop(source, quad) {
    const canvas = await readCaptureCanvas(source.file);
    return photo(
      warpCaptureCanvas(
        canvas,
        quad.map(({ x, y }) => ({
          x: x * canvas.width,
          y: y * canvas.height,
        })) as Quad,
      ),
    );
  },
  async cache(key, urls, progress, signal) {
    const entries: Record<string, string> = {};
    for (const [index, url] of urls.entries()) {
      const response = await fetch(url, { signal, credentials: "omit" });
      if (!response.ok)
        throw new Error(
          "Artwork unavailable. Check your connection and retry.",
        );
      const canvas = await readCaptureCanvas(await response.blob(), 720);
      entries[url] = canvas.toDataURL("image/jpeg", 0.86);
      progress(index + 1);
    }
    return entries;
  },
  // The encoded images live in the account's IndexedDB record.
  async clear() {},
  async share(text) {
    if (navigator.share) await navigator.share({ text });
    else await navigator.clipboard.writeText(text);
  },
  async exportFile(json) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([json], { type: "application/json" }),
    );
    link.download = "tcger-recording.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  },
  async importFile() {
    const [f] = await choose("application/json");
    if (f && f.size > 64 * 1024 * 1024)
      throw new Error("Recording exceeds 64 MB.");
    return f ? JSON.parse(await f.text()) : null;
  },
};
