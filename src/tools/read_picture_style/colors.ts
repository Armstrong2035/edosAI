import { PNG } from "pngjs";
import { PICTURE_COLOR_COUNT } from "../../behaviour/limits.js";

/**
 * The colours of a picture, read in code, because a model names colours badly.
 *
 * The pixels go into bins of similar colour. The palette takes the largest
 * bins first, with a bonus for vivid colours, because a vivid colour makes a
 * better ground for a slide than a grey one. A colour that is too close to one
 * that the palette already has is skipped. The light, dark and accent colours
 * are for the themes with two colours (a ground and an accent).
 */

export interface PictureColors {
  /** Up to PICTURE_COLOR_COUNT distinct colours, the strongest first. Fewer when the picture has fewer. */
  palette: string[];
  /** The lightest common colour, for a light ground. */
  light: string;
  /** The darkest common colour, for a dark ground. */
  dark: string;
  /** The most vivid common colour, for an accent. */
  accent: string;
}

/** Bits per channel of a bin. 4 bits make 16 levels of each channel. */
const BIN_BITS = 4;
/** A bin with less than this part of the pixels is noise, and is not light, dark or accent. */
const COMMON_SHARE = 0.02;
/** Two palette colours must be at least this far apart (RGB distance, 0 to 441). */
const MIN_DISTANCE = 60;
/** A picture with more pixels is read with a stride, so a large file stays fast. */
const MAX_PIXELS = 256 * 256;

interface Bin {
  r: number;
  g: number;
  b: number;
  count: number;
}

/** Reads the colours of a PNG. Throws when the bytes are not a PNG or the picture has no opaque pixel. */
export function readPictureColors(png: Buffer): PictureColors {
  const image = PNG.sync.read(png);
  const bins = binPixels(image);
  if (!bins.length) throw new Error("the picture has no opaque pixels");
  const total = bins.reduce((sum, bin) => sum + bin.count, 0);

  const palette: Bin[] = [];
  const ranked = [...bins].sort((a, b) => score(b) - score(a));
  for (const bin of ranked) {
    if (palette.length >= PICTURE_COLOR_COUNT) break;
    if (palette.some((p) => distance(p, bin) < MIN_DISTANCE)) continue;
    palette.push(bin);
  }

  const common = bins.filter((bin) => bin.count / total >= COMMON_SHARE);
  const pool = common.length ? common : bins;
  const light = pool.reduce((a, b) => (luminance(b) > luminance(a) ? b : a));
  const dark = pool.reduce((a, b) => (luminance(b) < luminance(a) ? b : a));
  const accent = pool.reduce((a, b) => (saturation(b) > saturation(a) ? b : a));

  return { palette: palette.map(hexOf), light: hexOf(light), dark: hexOf(dark), accent: hexOf(accent) };
}

/** The bins of the opaque pixels, each with its mean colour. */
function binPixels(image: PNG): Bin[] {
  const pixels = image.width * image.height;
  const stride = Math.max(1, Math.floor(pixels / MAX_PIXELS));
  const bins = new Map<number, Bin>();
  const shift = 8 - BIN_BITS;
  for (let i = 0; i < pixels; i += stride) {
    const o = i * 4;
    if (image.data[o + 3]! < 128) continue;
    const r = image.data[o]!;
    const g = image.data[o + 1]!;
    const b = image.data[o + 2]!;
    const key = ((r >> shift) << (2 * BIN_BITS)) | ((g >> shift) << BIN_BITS) | (b >> shift);
    const bin = bins.get(key) ?? { r: 0, g: 0, b: 0, count: 0 };
    bin.r += r;
    bin.g += g;
    bin.b += b;
    bin.count += 1;
    bins.set(key, bin);
  }
  return [...bins.values()].map((bin) => ({
    r: bin.r / bin.count,
    g: bin.g / bin.count,
    b: bin.b / bin.count,
    count: bin.count,
  }));
}

/** The rank of a bin for the palette: its size, with up to double for a vivid colour. */
function score(bin: Bin): number {
  return bin.count * (1 + saturation(bin));
}

/** The HSL saturation, 0 to 1. */
function saturation(bin: Bin): number {
  const max = Math.max(bin.r, bin.g, bin.b) / 255;
  const min = Math.min(bin.r, bin.g, bin.b) / 255;
  const lightness = (max + min) / 2;
  if (max === min) return 0;
  return (max - min) / (1 - Math.abs(2 * lightness - 1));
}

/** The perceived lightness, 0 to 255 (Rec. 601 weights). */
function luminance(bin: Bin): number {
  return 0.299 * bin.r + 0.587 * bin.g + 0.114 * bin.b;
}

function distance(a: Bin, b: Bin): number {
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
}

function hexOf(bin: Bin): string {
  const part = (v: number) => Math.round(v).toString(16).padStart(2, "0");
  return `#${part(bin.r)}${part(bin.g)}${part(bin.b)}`.toUpperCase();
}
