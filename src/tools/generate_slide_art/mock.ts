import { PNG } from "pngjs";

/**
 * Offline stand-in for OpenAI 3D cutout generation.
 *
 * Paints a 512x512 RGBA PNG with a smooth three-point-lit 3D vinyl sculpture
 * and soft grounded contact shadow over a transparent background, so runs,
 * brand character sheets and visual re-rolls work with no API key.
 */

const PALETTES: ReadonlyArray<{ base: [number, number, number]; accent: [number, number, number] }> = [
  { base: [255, 86, 48], accent: [255, 214, 68] },
  { base: [34, 184, 152], accent: [255, 255, 255] },
  { base: [56, 116, 255], accent: [255, 198, 66] },
  { base: [238, 70, 148], accent: [255, 240, 210] },
];

function hashText(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function generateMockArtPng(seedText: string, isMascot: boolean): Buffer {
  const size = 512;
  const png = new PNG({ width: size, height: size });
  const seed = hashText(seedText || "revibe-3d");
  const colors = PALETTES[seed % PALETTES.length]!;

  const cx = 256;
  const cy = isMascot ? 250 : 242;
  const radius = isMascot ? 132 : 144;

  // Normalized key-light vector (upper-left front).
  const lx = -0.45;
  const ly = -0.55;
  const lz = 0.7;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (size * y + x) << 2;

      // Soft contact shadow at base.
      const sx = (x - cx) / 145;
      const sy = (y - 426) / 24;
      const shadowDist = sx * sx + sy * sy;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      if (shadowDist < 1) {
        a = clampByte((1 - shadowDist) * (1 - shadowDist) * 115);
      }

      // Main 3D vinyl sphere / mascot body.
      const dx = (x - cx) / radius;
      const dy = (y - cy) / (isMascot ? radius * 1.08 : radius);
      const d2 = dx * dx + dy * dy;

      if (d2 <= 1) {
        const nz = Math.sqrt(Math.max(0, 1 - d2));
        const diffuse = Math.max(0, dx * lx + dy * ly + nz * lz);
        const rim = Math.pow(1 - nz, 2.4) * 0.38;
        const spec = Math.pow(Math.max(0, dx * -0.35 + dy * -0.45 + nz * 0.82), 26) * 0.55;

        const stripe = !isMascot && Math.abs(dy * 0.85 + dx * 0.25) < 0.2 ? colors.accent : colors.base;
        const lit = 0.34 + diffuse * 0.72 + rim;

        r = clampByte(stripe[0] * lit + 255 * spec);
        g = clampByte(stripe[1] * lit + 255 * spec);
        b = clampByte(stripe[2] * lit + 255 * spec);
        const edgeAlpha = d2 > 0.96 ? (1 - d2) / 0.04 : 1;
        a = clampByte(edgeAlpha * 255);

        // Mascot visor and expressive eyes so mascot mode reads clearly as a character.
        if (isMascot && dy > -0.32 && dy < 0.16 && Math.abs(dx) < 0.62) {
          r = clampByte(24 + 45 * spec);
          g = clampByte(28 + 45 * spec);
          b = clampByte(38 + 50 * spec);
          const leftEye = (dx + 0.26) * (dx + 0.26) + (dy + 0.08) * (dy + 0.08);
          const rightEye = (dx - 0.26) * (dx - 0.26) + (dy + 0.08) * (dy + 0.08);
          if (leftEye < 0.016 || rightEye < 0.016) {
            r = colors.accent[0];
            g = colors.accent[1];
            b = colors.accent[2];
          }
        }
      }

      png.data[idx] = r;
      png.data[idx + 1] = g;
      png.data[idx + 2] = b;
      png.data[idx + 3] = a;
    }
  }

  return PNG.sync.write(png);
}

/**
 * Offline stand-in for a Revibe Photo photograph: an opaque 4:5 PNG with a sky that
 * fades to the ground and one soft subject in the middle band, where a real photo
 * keeps its subject. The colours come from the brief, so each slide looks different.
 */
export function generateMockPhotoPng(seedText: string): Buffer {
  const width = 400;
  const height = 500;
  const png = new PNG({ width, height });
  const seed = hashText(seedText || "revibe-photo");
  const colors = PALETTES[seed % PALETTES.length]!;
  const sky: [number, number, number] = [196, 214, 232];
  const ground: [number, number, number] = [92, 84, 74];

  for (let y = 0; y < height; y++) {
    const t = y / (height - 1);
    for (let x = 0; x < width; x++) {
      const idx = (width * y + x) << 2;
      let rgb = sky.map((c, i) => c + (ground[i]! - c) * t) as [number, number, number];
      const dx = (x - width / 2) / 120;
      const dy = (y - height * 0.5) / 110;
      const d2 = dx * dx + dy * dy;
      if (d2 < 1) {
        const lit = 0.55 + 0.45 * Math.sqrt(1 - d2);
        rgb = colors.base.map((c) => c * lit) as [number, number, number];
      }
      png.data[idx] = clampByte(rgb[0]);
      png.data[idx + 1] = clampByte(rgb[1]);
      png.data[idx + 2] = clampByte(rgb[2]);
      png.data[idx + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}
