import type { PictureColors } from "./colors.js";
import type { Input } from "./tool.js";

/**
 * Offline stand-in for the picture reader. It chooses from the colours that
 * the code read: a dark picture gets the last font pairing, a light one the
 * first; a vivid picture gets a clean ground and round corners, a calm one
 * gets the first texture that is not clean. The app then runs with no key.
 */
export function mockPictureStyle(input: Input, colors: PictureColors) {
  const dark = brightness(colors.palette[0] ?? colors.light) < 110;
  const vivid = spread(colors.accent) > 120;
  const pairing = dark ? input.fontPairings[input.fontPairings.length - 1] : input.fontPairings[0];
  const texture = vivid
    ? input.textures.find((t) => t.id === "none") ?? input.textures[0]
    : input.textures.find((t) => t.id !== "none") ?? input.textures[0];
  return {
    fontPairingId: pairing?.id ?? "",
    surfaceTexture: texture?.id ?? "",
    roundedCorners: vivid,
    note: `Sample reading with no image key: a ${dark ? "dark" : "light"}, ${vivid ? "vivid" : "calm"} picture.`,
  };
}

function channels(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function brightness(hex: string): number {
  const [r, g, b] = channels(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** The distance between the strongest and the weakest channel: high for a vivid colour. */
function spread(hex: string): number {
  const values = channels(hex);
  return Math.max(...values) - Math.min(...values);
}
