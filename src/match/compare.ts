import fs from "node:fs";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { ssim } from "ssim.js";

/**
 * Image comparison for the match test.
 *
 * - SSIM (structural similarity) scores how alike two images look, from 0 to
 *   1. It compares local brightness, contrast and structure, so a box that
 *   moved or a font that changed lowers it. Small anti-aliasing noise does not.
 *   The library is ssim.js.
 * - pixelmatch draws the heat map. It marks each pixel that differs, and it
 *   ignores anti-aliased edge pixels.
 */

export interface Image {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function readPng(file: string): Image {
  const png = PNG.sync.read(fs.readFileSync(file));
  return { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) };
}

export function writePng(file: string, image: Image): void {
  const png = new PNG({ width: image.width, height: image.height });
  png.data = Buffer.from(image.data);
  fs.writeFileSync(file, PNG.sync.write(png));
}

/** SSIM needs an 11 x 11 window, so a region smaller than this is padded. */
const MIN_REGION = 24;

/** Copies a rectangle out of an image. The rectangle is clamped to the image. */
export function crop(image: Image, region: Region): Image {
  const x0 = Math.max(0, Math.floor(region.x));
  const y0 = Math.max(0, Math.floor(region.y));
  const x1 = Math.min(image.width, Math.ceil(region.x + region.w));
  const y1 = Math.min(image.height, Math.ceil(region.y + region.h));
  const width = Math.max(1, x1 - x0);
  const height = Math.max(1, y1 - y0);

  const data = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++) {
    const from = ((y0 + row) * image.width + x0) * 4;
    data.set(image.data.subarray(from, from + width * 4), row * width * 4);
  }
  return { width, height, data };
}

/** Grows a region on every side, so a small text box still has context. */
export function pad(region: Region, by: number): Region {
  const grow = (size: number) => Math.max(by, (MIN_REGION - size) / 2);
  const gx = grow(region.w);
  const gy = grow(region.h);
  return { x: region.x - gx, y: region.y - gy, w: region.w + gx * 2, h: region.h + gy * 2 };
}

/**
 * The SSIM score of two images, or of one region in both.
 *
 * Downsampling is off. The library downsamples a large image by default,
 * which hides a shift of a few pixels, and a shifted box is a fault this test
 * exists to find.
 */
export function ssimScore(a: Image, b: Image, region?: Region): number {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`image sizes differ: ${a.width}x${a.height} and ${b.width}x${b.height}`);
  }
  const left = region ? crop(a, region) : a;
  const right = region ? crop(b, region) : b;
  return ssim(left, right, { downsample: false, ssim: "weber" }).mssim;
}

/** A heat map of the pixels that differ. Returns the image and the count. */
export function heatMap(a: Image, b: Image): { image: Image; differing: number } {
  const out = new Uint8ClampedArray(a.width * a.height * 4);
  const differing = pixelmatch(a.data, b.data, out, a.width, a.height, {
    threshold: 0.1,
    alpha: 0.25,
    diffColor: [230, 30, 60],
    diffColorAlt: [30, 110, 230],
  });
  return { image: { width: a.width, height: a.height, data: out }, differing };
}

/** Puts images next to each other, with a gap, on one canvas. */
export function sideBySide(images: Image[], gap = 24): Image {
  const height = Math.max(...images.map((i) => i.height));
  const width = images.reduce((sum, i) => sum + i.width, 0) + gap * (images.length - 1);
  const data = new Uint8ClampedArray(width * height * 4).fill(255);

  let left = 0;
  for (const image of images) {
    for (let row = 0; row < image.height; row++) {
      const from = row * image.width * 4;
      data.set(image.data.subarray(from, from + image.width * 4), (row * width + left) * 4);
    }
    left += image.width + gap;
  }
  return { width, height, data };
}

/** Draws a rectangle outline on an image, in place. */
export function outline(image: Image, region: Region, rgb: [number, number, number], size = 3): void {
  const x0 = Math.max(0, Math.round(region.x));
  const y0 = Math.max(0, Math.round(region.y));
  const x1 = Math.min(image.width - 1, Math.round(region.x + region.w));
  const y1 = Math.min(image.height - 1, Math.round(region.y + region.h));
  const paint = (x: number, y: number) => {
    const i = (y * image.width + x) * 4;
    image.data[i] = rgb[0];
    image.data[i + 1] = rgb[1];
    image.data[i + 2] = rgb[2];
    image.data[i + 3] = 255;
  };
  for (let t = 0; t < size; t++) {
    for (let x = x0; x <= x1; x++) {
      if (y0 + t <= y1) paint(x, y0 + t);
      if (y1 - t >= y0) paint(x, y1 - t);
    }
    for (let y = y0; y <= y1; y++) {
      if (x0 + t <= x1) paint(x0 + t, y);
      if (x1 - t >= x0) paint(x1 - t, y);
    }
  }
}
