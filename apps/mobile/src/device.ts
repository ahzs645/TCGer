import { randomUUID } from "expo-crypto";
import * as DocumentPicker from "expo-document-picker";
import { File as DeviceFile, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import * as Sharing from "expo-sharing";
import { SQLiteStorage } from "expo-sqlite/kv-store";
import { localLibrary } from "@tcg/client-runtime/local";
import type { PickPhoto } from "@tcg/client-ui/explorer";

export const db = new SQLiteStorage("tcger-preview.db");
const key = "portable-library-v2";
export const deviceLibrary = localLibrary({
  read: () => db.getItemAsync(key),
  write: (value) => db.setItemAsync(key, value),
  newId: randomUUID,
});

export async function previousLibrary() {
  const value = await db.getItemAsync(key);
  if (!value)
    throw new Error("There is no earlier preview library on this device.");
  return JSON.parse(value);
}

export async function importFile() {
  const result = await DocumentPicker.getDocumentAsync({
    type: "application/json",
    copyToCacheDirectory: true,
  });
  if (result.canceled) return null;
  const file = new DeviceFile(result.assets[0].uri);
  try {
    return JSON.parse(await file.text());
  } finally {
    if (file.exists) file.delete();
  }
}

export async function exportFile(json: string) {
  if (!(await Sharing.isAvailableAsync()))
    throw new Error("Sharing is unavailable on this device.");
  const file = new DeviceFile(Paths.cache, "tcger-" + randomUUID() + ".json");
  try {
    file.create();
    file.write(json);
    await Sharing.shareAsync(file.uri, {
      mimeType: "application/json",
      UTI: "public.json",
    });
  } finally {
    if (file.exists) file.delete();
  }
}

export const pickPhoto: PickPhoto = async (source) => {
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ["images"],
    quality: 0.9,
    exif: false,
  };
  if (
    source === "camera" &&
    !(await ImagePicker.requestCameraPermissionsAsync()).granted
  )
    throw new Error("Camera access denied.");
  const result =
    source === "camera"
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled) return null;
  const asset = result.assets[0];
  // React Native multipart uses a URI descriptor where the DOM accepts File.
  return {
    uri: asset.uri,
    name: asset.fileName || "card.jpg",
    type: asset.mimeType || "image/jpeg",
  } as unknown as File;
};
