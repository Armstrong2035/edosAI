import { PNG } from "pngjs";

/**
 * Corner-seeded flood-fill & chroma-key background remover.
 *
 * - Native transparent PNGs (corner alpha < 32) pass straight through untouched.
 * - Solid chroma-green (#00FF00), chroma-magenta (#FF00FF), or uniform solid
 *   studio backdrops are removed via an 8-connected border flood-fill so
 *   interior details on the 3D character/object (white eyes, green stems, pink
 *   accents) are preserved inside the silhouette.
 * - A 1-pixel anti-aliased fringe pass feathers silhouette edges and removes
 *   green/magenta colour spill.
 */

type BackdropInfo = {
  kind: "transparent" | "green" | "magenta" | "solid" | "complex";
  r: number;
  g: number;
  b: number;
};

function colorDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function inspectCorners(png: PNG): BackdropInfo {
  const w = png.width;
  const h = png.height;
  const insetX = Math.min(4, Math.floor(w / 8));
  const insetY = Math.min(4, Math.floor(h / 8));
  const samples: Array<[number, number]> = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
    [insetX, insetY],
    [w - 1 - insetX, insetY],
    [insetX, h - 1 - insetY],
    [w - 1 - insetX, h - 1 - insetY],
  ];

  let transparentCount = 0;
  const opaque: Array<[number, number, number]> = [];

  for (const [x, y] of samples) {
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const idx = (w * y + x) << 2;
    const a = png.data[idx + 3]!;
    if (a < 32) {
      transparentCount += 1;
    } else {
      opaque.push([png.data[idx]!, png.data[idx + 1]!, png.data[idx + 2]!]);
    }
  }

  if (transparentCount >= 3 || opaque.length < 3) {
    return { kind: "transparent", r: 0, g: 0, b: 0 };
  }

  // Median RGB across corner samples.
  const rs = opaque.map((p) => p[0]).sort((a, b) => a - b);
  const gs = opaque.map((p) => p[1]).sort((a, b) => a - b);
  const bs = opaque.map((p) => p[2]).sort((a, b) => a - b);
  const mid = Math.floor(opaque.length / 2);
  const mr = rs[mid]!;
  const mg = gs[mid]!;
  const mb = bs[mid]!;

  const matching = opaque.filter(([r, g, b]) => colorDist(r, g, b, mr, mg, mb) <= 65).length;
  if (matching < Math.ceil(opaque.length * 0.6)) {
    return { kind: "complex", r: mr, g: mg, b: mb };
  }

  if (mg > 145 && mg - Math.max(mr, mb) > 50) {
    return { kind: "green", r: mr, g: mg, b: mb };
  }
  if (mr > 145 && mb > 145 && Math.min(mr, mb) - mg > 50) {
    return { kind: "magenta", r: mr, g: mg, b: mb };
  }
  return { kind: "solid", r: mr, g: mg, b: mb };
}

function matchesBackdrop(
  r: number,
  g: number,
  b: number,
  info: BackdropInfo,
): boolean {
  if (info.kind === "green") {
    return (g > 110 && g - Math.max(r, b) > 34) || colorDist(r, g, b, info.r, info.g, info.b) <= 78;
  }
  if (info.kind === "magenta") {
    return (r > 110 && b > 110 && Math.min(r, b) - g > 34) || colorDist(r, g, b, info.r, info.g, info.b) <= 78;
  }
  return colorDist(r, g, b, info.r, info.g, info.b) <= 44;
}

export function stripChromaBackground(pngBuffer: Buffer): Buffer {
  let png: PNG;
  try {
    png = PNG.sync.read(pngBuffer);
  } catch {
    return pngBuffer;
  }

  const info = inspectCorners(png);
  if (info.kind === "transparent" || info.kind === "complex") {
    return pngBuffer;
  }

  const w = png.width;
  const h = png.height;
  const total = w * h;
  const data = png.data;
  const visited = new Uint8Array(total);
  const bgMask = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const trySeed = (x: number, y: number) => {
    const pos = y * w + x;
    if (visited[pos]) return;
    visited[pos] = 1;
    const idx = pos << 2;
    if (matchesBackdrop(data[idx]!, data[idx + 1]!, data[idx + 2]!, info)) {
      bgMask[pos] = 1;
      queue[tail++] = pos;
    }
  };

  for (let x = 0; x < w; x++) {
    trySeed(x, 0);
    trySeed(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    trySeed(0, y);
    trySeed(w - 1, y);
  }

  while (head < tail) {
    const pos = queue[head++]!;
    const x = pos % w;
    const y = (pos - x) / w;

    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= h) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= w) continue;
        const npos = ny * w + nx;
        if (visited[npos]) continue;
        visited[npos] = 1;
        const idx = npos << 2;
        if (matchesBackdrop(data[idx]!, data[idx + 1]!, data[idx + 2]!, info)) {
          bgMask[npos] = 1;
          queue[tail++] = npos;
        }
      }
    }
  }

  // Clear flood-filled backdrop and soften + despill the 1-2px silhouette boundary.
  for (let pos = 0; pos < total; pos++) {
    const idx = pos << 2;
    if (bgMask[pos]) {
      data[idx + 3] = 0;
      continue;
    }

    const x = pos % w;
    const y = (pos - x) / w;
    let bgNeighbors = 0;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= h) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        if (nx < 0 || nx >= w) continue;
        if (bgMask[ny * w + nx]) bgNeighbors += 1;
      }
    }

    if (bgNeighbors === 0) continue;

    const r = data[idx]!;
    const g = data[idx + 1]!;
    const b = data[idx + 2]!;
    const a = data[idx + 3]!;
    const dist = colorDist(r, g, b, info.r, info.g, info.b);
    const keep = Math.max(0.18, Math.min(1, dist / 145)) * (bgNeighbors >= 5 ? 0.65 : 0.88);
    data[idx + 3] = Math.round(a * keep);

    if (info.kind === "green" && g > Math.max(r, b)) {
      data[idx + 1] = Math.min(g, Math.round((r + b) * 0.56));
    } else if (info.kind === "magenta" && Math.min(r, b) > g) {
      const cap = Math.max(g, Math.round((r + g + b) / 3));
      data[idx] = Math.min(r, cap);
      data[idx + 2] = Math.min(b, cap);
    }
  }

  return PNG.sync.write(png);
}
