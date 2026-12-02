import * as ImagePicker from "expo-image-picker";
import { File, Paths } from "expo-file-system";
export async function choosePhoto(): Promise<string | undefined> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: true,
    aspect: [3, 4],
    quality: 0.75,
  });
  if (result.canceled) return;
  const source = new File(result.assets[0].uri);
  const destination = new File(
    Paths.document,
    `campusplus-photo-${Date.now()}.${source.extension.replace(/^\./, "") || "jpg"}`,
  );
  source.copy(destination);
  return destination.uri;
}
export function removePhoto(uri: string) {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    /* old photo cleanup can be retried later */
  }
}
