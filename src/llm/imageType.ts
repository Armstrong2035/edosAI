/**
 * The type of an image from its first bytes. The image model returns a PNG
 * cutout or a JPEG photo, and a person can upload either, so the code that
 * stores or embeds an image reads its type here and never trusts a file name.
 */

export type ImageMime = "image/png" | "image/jpeg" | "image/webp" | "image/gif";

/** The type of the image bytes. Unknown bytes count as PNG, the type that the image model returns most. */
export function imageMimeOf(bytes: Buffer): ImageMime {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  if (bytes.subarray(0, 3).toString("ascii") === "GIF") return "image/gif";
  return "image/png";
}

const EXTENSION: Record<ImageMime, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

/** The file extension for the image bytes, with no dot. */
export function imageExtensionOf(bytes: Buffer): string {
  return EXTENSION[imageMimeOf(bytes)];
}
