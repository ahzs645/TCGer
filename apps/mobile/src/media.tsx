import { useEffect, useRef, useState } from "react";
import { Platform, Share } from "react-native";
import { requireOptionalNativeModule } from "expo";
import type { DeviceScanner } from "@tcg/client-runtime/library";
import { randomUUID } from "expo-crypto";
import { CameraView, useCameraPermissions } from "expo-camera";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { File as LocalFile, Directory, Paths } from "expo-file-system";
import { launchImageLibraryAsync } from "expo-image-picker";
import type { CameraProps, WorkspaceIO } from "@tcg/client-ui/toolkit";
import type { Photo } from "@tcg/client-runtime/operations";
import { Button } from "@tcg/client-ui/ui";
import { db, importFile, exportFile } from "./device";

const nativeScanner =
  requireOptionalNativeModule<
    DeviceScanner & {
      scanFooter(uri: string): Promise<string>;
      crop(uri: string, points: number[]): Promise<string>;
    }
  >("TCGerScanner") ?? undefined;

// The standalone model installer uses atomic file moves from Android 8.
// Keep browser files, cancellation and progress callbacks out of Expo's bridge.
export const androidScanner: DeviceScanner | undefined =
  Platform.OS === "android" && Platform.Version >= 26 && nativeScanner
    ? {
        footer: (source) => nativeScanner.scanFooter(source.uri),
        recognize: (uri, game, set) => nativeScanner.recognize(uri, game, set),
        diagnostics: (game, verify) => nativeScanner.diagnostics(game, verify),
      }
    : undefined;

async function photo(
  uri: string,
  actions: Parameters<typeof manipulateAsync>[1] = [],
): Promise<Photo> {
  const result = await manipulateAsync(uri, actions, {
    compress: 0.92,
    format: SaveFormat.JPEG,
  });
  const file = {
    name: "capture.jpg",
    type: "image/jpeg",
    uri: result.uri,
    size: new LocalFile(result.uri).size,
  } as unknown as File;
  return { uri: result.uri, width: result.width, height: result.height, file };
}
function Camera({ torch, capture, onPhoto, fail }: CameraProps) {
  const ref = useRef<CameraView>(null),
    last = useRef(capture);
  const [permission, request] = useCameraPermissions();
  const [ready, set] = useState(false);
  const cb = useRef({ onPhoto, fail });
  useEffect(() => {
    cb.current = { onPhoto, fail };
  });
  useEffect(() => {
    if (capture === last.current || !ready || !ref.current) return;
    last.current = capture;
    let live = true;
    ref.current
      .takePictureAsync({ quality: 0.92, shutterSound: false })
      .then((p) => photo(p.uri))
      .then(
        (value) => {
          if (live) cb.current.onPhoto(value);
        },
        (e) => {
          if (live) cb.current.fail(String(e));
        },
      );
    return () => {
      live = false;
    };
  }, [capture, ready]);
  if (!permission?.granted)
    return (
      <Button
        title="Allow camera"
        onPress={() =>
          void request().then((p) => {
            if (!p.granted)
              fail("Enable camera permission in device settings.");
          })
        }
      />
    );
  return (
    <CameraView
      ref={ref}
      style={{ height: 340 }}
      facing="back"
      enableTorch={torch}
      onCameraReady={() => set(true)}
      onMountError={(e) => fail(e.message)}
    />
  );
}
function packFolder(key: string) {
  if (!/^[a-zA-Z0-9-]+$/.test(key)) throw new Error("Invalid pack directory.");
  return new Directory(Paths.document, "pack-" + key);
}
export const mobileMedia: WorkspaceIO = {
  id: randomUUID,
  store: {
    read: (key) => db.getItemAsync(key),
    write: (key, v) => db.setItemAsync(key, v),
  },
  importFile,
  exportFile,
  camera: Camera,
  async photos(many) {
    const result = await launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: many,
      selectionLimit: many ? 25 : 1,
    });
    const photos = [];
    for (const asset of result.assets ?? []) {
      const resize =
        asset.width > asset.height ? { width: 2400 } : { height: 2400 };
      photos.push(
        await photo(
          asset.uri,
          Math.max(asset.width, asset.height) > 2400 ? [{ resize }] : [],
        ),
      );
    }
    return photos;
  },
  decode: (uri) => photo(uri),
  encode: async (p) =>
    "data:image/jpeg;base64," + (await new LocalFile(p.uri).base64()),
  rotate: (source, degrees) => photo(source.uri, [{rotate:degrees}]),
  async crop(source, quad) {
    if (nativeScanner) {
      const uri = await nativeScanner.crop(
        source.uri,
        quad.flatMap(({ x, y }) => [x, y]),
      );
      try {
        return await photo(uri);
      } finally {
        new LocalFile(uri).delete();
      }
    }
    const xs = quad.map((p) => p.x * source.width),
      ys = quad.map((p) => p.y * source.height);
    const originX = Math.floor(Math.min(...xs)),
      originY = Math.floor(Math.min(...ys));
    const crop = {
      originX,
      originY,
      width: Math.ceil(Math.max(...xs)) - originX,
      height: Math.ceil(Math.max(...ys)) - originY,
    };
    return photo(source.uri, [{ crop }]);
  },
  async cache(key, urls, progress, signal) {
    const folder = packFolder(key);
    folder.create({ idempotent: true });
    const map: Record<string, string> = {};
    try {
      for (const [index, url] of urls.entries()) {
        if (signal.aborted) throw new Error("Download cancelled.");
        const file = await LocalFile.downloadFileAsync(
          url,
          new LocalFile(folder, index + ".jpg"),
        );
        if (!file.size) throw new Error("Empty pack artwork.");
        map[url] = file.uri;
        progress(index + 1);
      }
      return map;
    } catch (error) {
      if (folder.exists) folder.delete();
      throw error;
    }
  },
  async clear(key) {
    const folder = packFolder(key);
    if (folder.exists) folder.delete();
  },
  async share(message) {
    await Share.share({ message });
  },
};
