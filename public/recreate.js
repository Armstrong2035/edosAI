/* ======================================================================
   Recreate a design from images: find the text, then remove it.

   The functions take raw RGBA pixels, so they run in the browser on a canvas
   and in Node on a decoded PNG (the verify script tests them that way).
   They need no network and no model. They work best on flat or smooth
   backgrounds. Text over a photo still gets a box, but the fill that removes
   it can leave a smudge.
   ====================================================================== */

/** Box average to a smaller copy, so the search stays fast on large images. */
function downscale(data, w, h, maxW) {
  const s = Math.min(1, maxW / w);
  const dw = Math.max(1, Math.round(w * s));
  const dh = Math.max(1, Math.round(h * s));
  const out = new Float32Array(dw * dh * 3);
  const cnt = new Float32Array(dw * dh);
  for (let y = 0; y < h; y++) {
    const dy = Math.min(dh - 1, Math.floor(y * s));
    for (let x = 0; x < w; x++) {
      const dx = Math.min(dw - 1, Math.floor(x * s));
      const i = (y * w + x) * 4;
      const o = dy * dw + dx;
      out[o * 3] += data[i];
      out[o * 3 + 1] += data[i + 1];
      out[o * 3 + 2] += data[i + 2];
      cnt[o]++;
    }
  }
  for (let o = 0; o < dw * dh; o++) {
    const c = cnt[o] || 1;
    out[o * 3] /= c;
    out[o * 3 + 1] /= c;
    out[o * 3 + 2] /= c;
  }
  return { rgb: out, w: dw, h: dh, scale: s };
}

/** The mean of a square around each pixel, from an integral image. */
function boxMean(values, w, h, r) {
  const ii = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += values[y * w + x];
      ii[(y + 1) * (w + 1) + x + 1] = ii[y * (w + 1) + x + 1] + row;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const sum = ii[y1 * (w + 1) + x1] - ii[y0 * (w + 1) + x1] - ii[y1 * (w + 1) + x0] + ii[y0 * (w + 1) + x0];
      out[y * w + x] = sum / ((y1 - y0) * (x1 - x0));
    }
  }
  return out;
}

const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};
const hex = (r, g, b) => "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase();

/**
 * Finds the blocks of text in an image.
 * Returns blocks in image pixels: { x, y, w, h, lines, lineHeight, size, align,
 * color, background, weight, uppercase }.
 */
export function detectText(data, width, height) {
  const { rgb, w, h, scale } = downscale(data, width, height, 640);
  const n = w * h;
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) lum[i] = 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2];

  // Ink: a pixel that differs clearly from the mean of its neighbourhood.
  const r = Math.max(6, Math.round(w * 0.025));
  const mean = boxMean(lum, w, h, r);
  const first = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (Math.abs(lum[i] - mean[i]) > 26) first[i] = 1;
  // Near the text, the mean takes in the text itself, so a halo of background
  // counts as ink. Measure the background again without the first ink.
  const bgOnly = new Float32Array(n);
  const weight = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    weight[i] = first[i] ? 0 : 1;
    bgOnly[i] = first[i] ? 0 : lum[i];
  }
  const sumBg = boxMean(bgOnly, w, h, r);
  const sumW = boxMean(weight, w, h, r);
  const ink = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const bg = sumW[i] > 0.05 ? sumBg[i] / sumW[i] : mean[i];
    if (Math.abs(lum[i] - bg) > 32) ink[i] = 1;
  }

  // The generous first mask gives the shape of each line. The strict mask
  // measures it, so that a halo does not make the text look larger.
  // Join the letters of a line: close short gaps along each row, then one pixel down.
  const gap = Math.max(3, Math.round(w * 0.02));
  const smear = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    let last = -1;
    for (let x = 0; x < w; x++) {
      if (!first[y * w + x]) continue;
      if (last >= 0 && x - last <= gap) for (let k = last; k <= x; k++) smear[y * w + k] = 1;
      smear[y * w + x] = 1;
      last = x;
    }
  }
  for (let y = h - 2; y >= 0; y--) for (let x = 0; x < w; x++) if (smear[y * w + x]) smear[(y + 1) * w + x] = 1;

  // Connected parts of the smeared mask are line candidates.
  const label = new Int32Array(n).fill(-1);
  const parts = [];
  const stack = [];
  for (let start = 0; start < n; start++) {
    if (!smear[start] || label[start] >= 0) continue;
    const p = { x0: w, y0: h, x1: 0, y1: 0, ink: 0 };
    label[start] = parts.length;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop();
      const x = i % w;
      const y = (i / w) | 0;
      if (x < p.x0) p.x0 = x;
      if (x > p.x1) p.x1 = x;
      if (y < p.y0) p.y0 = y;
      if (y > p.y1) p.y1 = y;
      if (first[i]) p.ink++;
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const j of nb) {
        if (j >= 0 && smear[j] && label[j] < 0) {
          label[j] = parts.length;
          stack.push(j);
        }
      }
    }
    parts.push(p);
  }

  // Close lines touch through their ascenders and descenders, so one part can
  // hold several lines. Cut each part where the rows hold little ink.
  const split = [];
  for (const p of parts) {
    const rows = [];
    for (let y = p.y0; y <= p.y1; y++) {
      let c = 0;
      for (let x = p.x0; x <= p.x1; x++) c += first[y * w + x];
      rows.push(c);
    }
    let peak = 0;
    for (const c of rows) if (c > peak) peak = c;
    const low = peak * 0.12;
    let start = -1;
    const runs = [];
    rows.forEach((c, k) => {
      if (c > low && start < 0) start = k;
      if ((c <= low || k === rows.length - 1) && start >= 0) {
        runs.push([start, c <= low ? k - 1 : k]);
        start = -1;
      }
    });
    // A run that is very thin next to the others is an accent or a rule, not a line.
    const tall = Math.max(1, ...runs.map(([a, b]) => b - a + 1));
    for (const [a, b] of runs) {
      if (b - a + 1 < tall * 0.25 && runs.length > 1) continue;
      // Take back the ascenders and descenders that fell under the cut.
      let ya = p.y0 + a;
      let yb = p.y0 + b;
      while (ya > p.y0 && rows[ya - 1 - p.y0] > 0 && rows[ya - 1 - p.y0] <= low && ya > p.y0 + a - (b - a) * 0.35) ya--;
      while (yb < p.y1 && rows[yb + 1 - p.y0] > 0 && rows[yb + 1 - p.y0] <= low && yb < p.y0 + b + (b - a) * 0.35) yb++;
      // Measure with the strict mask. Fall back to the first mask for faint text.
      const box = (mask) => {
        let x0 = p.x1, x1 = p.x0, y0 = yb, y1 = ya, count = 0;
        for (let y = ya; y <= yb; y++) {
          for (let x = p.x0; x <= p.x1; x++) {
            if (!mask[y * w + x]) continue;
            count++;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
        return x1 >= x0 ? { x0, x1, y0, y1, ink: count } : null;
      };
      const strict = box(ink);
      const loose = box(first);
      const pick = strict && strict.ink > 0.3 * (loose ? loose.ink : 1) ? strict : loose;
      if (!pick) continue;
      // The x-height: the band of rows that most letters fill.
      const prof = [];
      for (let y = pick.y0; y <= pick.y1; y++) {
        let c = 0;
        for (let x = pick.x0; x <= pick.x1; x++) c += ink[y * w + x];
        prof.push(c);
      }
      let top = 0;
      for (const c of prof) if (c > top) top = c;
      pick.xh = prof.filter((c) => c > top * 0.5).length;
      split.push(pick);
    }
  }

  // Keep shapes that look like a line of text.
  let lines = split
    .map((p) => ({ ...p, w: p.x1 - p.x0 + 1, h: p.y1 - p.y0 + 1 }))
    .filter((p) => {
      const density = p.ink / (p.w * p.h);
      return p.h >= Math.max(4, h * 0.006) && p.h <= h * 0.2 && p.w >= p.h * 0.5 && density > 0.05 && density < 0.75 && p.w * p.h < w * h * 0.2 && !(p.w > w * 0.9 && p.h < h * 0.012);
    });

  // Join parts of one line that the smear did not reach.
  lines.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  const joined = [];
  for (const l of lines) {
    const m = joined.find((j) => {
      const overlap = Math.min(j.y1, l.y1) - Math.max(j.y0, l.y0);
      const gapX = Math.max(l.x0 - j.x1, j.x0 - l.x1);
      return overlap > 0.5 * Math.min(j.h, l.h) && gapX < 1.6 * Math.max(j.h, l.h) && Math.max(j.h, l.h) / Math.min(j.h, l.h) < 1.8;
    });
    if (m) {
      m.x0 = Math.min(m.x0, l.x0);
      m.x1 = Math.max(m.x1, l.x1);
      m.y0 = Math.min(m.y0, l.y0);
      m.y1 = Math.max(m.y1, l.y1);
      m.ink += l.ink;
      m.w = m.x1 - m.x0 + 1;
      m.h = m.y1 - m.y0 + 1;
    } else joined.push({ ...l });
  }
  lines = joined.sort((a, b) => a.y0 - b.y0);

  // Join lines of the same size that sit close below each other into blocks.
  const blocks = [];
  for (const l of lines) {
    const b = blocks.find((bk) => {
      const last = bk.lines[bk.lines.length - 1];
      const ratio = Math.max(last.h, l.h) / Math.min(last.h, l.h);
      const gapY = l.y0 - last.y1;
      const lineH = (last.h + l.h) / 2;
      const aligned =
        Math.abs(l.x0 - last.x0) < lineH * 1.5 ||
        Math.abs(l.x1 - last.x1) < lineH * 1.5 ||
        Math.abs((l.x0 + l.x1) / 2 - (last.x0 + last.x1) / 2) < lineH * 1.5;
      return ratio < 1.45 && gapY >= -2 && gapY < lineH * 1.1 && aligned;
    });
    if (b) b.lines.push(l);
    else blocks.push({ lines: [l] });
  }

  // Describe each block in full-size pixels.
  const inv = 1 / scale;
  return blocks
    .map((bk) => {
      const ls = bk.lines;
      const x0 = Math.min(...ls.map((l) => l.x0)) * inv;
      const y0 = Math.min(...ls.map((l) => l.y0)) * inv;
      const x1 = (Math.max(...ls.map((l) => l.x1)) + 1) * inv;
      const y1 = (Math.max(...ls.map((l) => l.y1)) + 1) * inv;
      const inkH = median(ls.map((l) => l.h)) * inv;
      const pitch = ls.length > 1 ? median(ls.slice(1).map((l, k) => l.y0 - ls[k].y0)) * inv : 0;
      // Lower-case text: the x-height is about half the font size. When the dense
      // band fills most of the line, the text is in capitals or has no small
      // letters, and the line height is about the cap height, 0.72 em.
      const size =
        median(
          ls.map((l) => {
            const ratio = (l.xh || l.h) / l.h;
            return ratio > 0.78 ? l.h / 0.72 : l.xh / 0.5;
          }),
        ) * inv;
      const lineHeight = ls.length > 1 ? Math.max(1, Math.min(2, pitch / size)) : 1.15;
      const density = ls.reduce((s, l) => s + l.ink, 0) / ls.reduce((s, l) => s + l.w * l.h, 0);
      const spread = (f) => {
        const v = ls.map(f);
        return Math.max(...v) - Math.min(...v);
      };
      let align;
      if (ls.length > 1) {
        const left = spread((l) => l.x0);
        const right = spread((l) => l.x1);
        const center = spread((l) => (l.x0 + l.x1) / 2);
        align = center < left * 0.6 && center < right * 0.6 ? "center" : right < left * 0.6 ? "right" : "left";
      } else {
        const cx = (x0 + x1) / 2;
        align = Math.abs(cx - width / 2) < width * 0.04 ? "center" : x0 > width * 0.5 ? "right" : "left";
      }
      return { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0), lines: ls.length, lineHeight: +lineHeight.toFixed(2), size: Math.round(size), align, weight: density > 0.36 ? 700 : density > 0.26 ? 600 : 400, inkHeight: inkH };
    })
    .filter((b) => b.w > 8 && b.h > 5)
    .map((b) => ({ ...b, ...colours(data, width, height, b) }));
}

/** The text colour and the background colour of a block, from its pixels and a ring around it. */
function colours(data, width, height, b) {
  const pad = Math.max(3, Math.round(b.inkHeight * 0.25));
  const ring = [];
  const x0 = Math.max(0, b.x - pad);
  const y0 = Math.max(0, b.y - pad);
  const x1 = Math.min(width - 1, b.x + b.w + pad);
  const y1 = Math.min(height - 1, b.y + b.h + pad);
  const px = (x, y) => {
    const i = (y * width + x) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
  for (let x = x0; x <= x1; x += 2) ring.push(px(x, y0), px(x, y1));
  for (let y = y0; y <= y1; y += 2) ring.push(px(x0, y), px(x1, y));
  const bg = [0, 1, 2].map((c) => median(ring.map((p) => p[c])));
  // The text pixels are the ones furthest from the background.
  const inside = [];
  for (let y = b.y; y < b.y + b.h; y += 2) for (let x = b.x; x < b.x + b.w; x += 2) inside.push(px(Math.min(width - 1, x), Math.min(height - 1, y)));
  const dist = (p) => Math.hypot(p[0] - bg[0], p[1] - bg[1], p[2] - bg[2]);
  const ds = inside.map(dist);
  let far = 0;
  for (const d of ds) if (d > far) far = d;
  const text = inside.filter((p, k) => ds[k] > far * 0.7);
  const tc = [0, 1, 2].map((c) => median(text.map((p) => p[c])));
  return { color: hex(...tc), background: hex(...bg) };
}

/**
 * Paints over each box with colours taken from just outside it, so a flat or
 * smoothly shaded background continues through. Changes `data` in place.
 */
export function removeText(data, width, height, boxes) {
  const at = (x, y, c) => data[(y * width + x) * 4 + c];
  const smooth = (arr) => arr.map((_, k) => {
    const win = arr.slice(Math.max(0, k - 4), k + 5);
    return [0, 1, 2].map((c) => median(win.map((p) => p[c])));
  });
  for (const b of boxes) {
    const pad = Math.max(4, Math.round((b.inkHeight || b.h) * 0.18));
    const x0 = Math.max(1, Math.floor(b.x - pad));
    const y0 = Math.max(1, Math.floor(b.y - pad));
    const x1 = Math.min(width - 2, Math.ceil(b.x + b.w + pad));
    const y1 = Math.min(height - 2, Math.ceil(b.y + b.h + pad));
    const top = [], bottom = [], left = [], right = [];
    for (let x = x0; x <= x1; x++) {
      top.push([0, 1, 2].map((c) => at(x, y0 - 1, c)));
      bottom.push([0, 1, 2].map((c) => at(x, y1 + 1, c)));
    }
    for (let y = y0; y <= y1; y++) {
      left.push([0, 1, 2].map((c) => at(x0 - 1, y, c)));
      right.push([0, 1, 2].map((c) => at(x1 + 1, y, c)));
    }
    const T = smooth(top), B = smooth(bottom), L = smooth(left), R = smooth(right);
    const bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0);
    for (let y = y0; y <= y1; y++) {
      const v = (y - y0) / bh;
      for (let x = x0; x <= x1; x++) {
        const u = (x - x0) / bw;
        const i = (y * width + x) * 4;
        for (let c = 0; c < 3; c++) {
          const vert = T[x - x0][c] * (1 - v) + B[x - x0][c] * v;
          const horiz = L[y - y0][c] * (1 - u) + R[y - y0][c] * u;
          data[i + c] = (vert + horiz) / 2;
        }
      }
    }
  }
  return data;
}

/** A first guess at the job of each block, from its size and its place. */
export function nameBlocks(blocks, width, height) {
  if (!blocks.length) return [];
  const biggest = blocks.reduce((a, b) => (b.size > a.size ? b : a));
  const used = new Set();
  const unique = (base) => {
    let name = base;
    for (let k = 2; used.has(name); k++) name = `${base}_${k}`;
    used.add(name);
    return name;
  };
  return blocks.map((b) => {
    const small = b.size < biggest.size * 0.6;
    const edge = b.y < height * 0.1 || b.y + b.h > height * 0.9;
    const tiny = b.size < height * 0.03;
    let base;
    if (b === biggest) base = "headline";
    else if (tiny && edge) base = "footer";
    else if (b.lines >= 2 && small) base = "body";
    else if (b.y + b.h <= biggest.y && b.lines === 1) base = "kicker";
    else base = b.lines >= 2 ? "body" : "subhead";
    // Small text at the top or the bottom edge is often a brand mark or a page number.
    return { ...b, name: unique(base), keep: base === "footer" };
  });
}

const GUIDANCE = {
  headline: "The main line of the slide. One clear claim in few words.",
  kicker: "A short label above the headline, two to four words.",
  subhead: "One short line that supports the headline.",
  body: "One idea in one to three short sentences.",
  footer: "A short line, such as the brand name.",
};

/**
 * Turns a detected block into a slot box. The box gets room to grow in the
 * direction of the text, so longer copy can still fit before auto-fit shrinks it.
 */
export function slotFromBlock(b, width, height, others) {
  const margin = Math.max(24, Math.min(b.x, width - b.x - b.w));
  let x = b.x, w = b.w;
  if (b.align === "left") w = Math.max(b.w, width - margin - b.x);
  else if (b.align === "right") {
    x = Math.min(b.x, margin);
    w = b.x + b.w - x;
  } else {
    x = Math.min(b.x, margin);
    w = width - 2 * x;
  }
  const extra = Math.round(b.size * (b.lines > 1 ? 1.2 : 0.6));
  let y = Math.max(0, b.y - Math.round(b.size * 0.15));
  let h = Math.min(height - y, b.h + extra);
  // Do not grow into the next block below.
  for (const o of others) {
    if (o === b || o.y <= b.y) continue;
    const overlapX = Math.min(x + w, o.x + o.w) - Math.max(x, o.x);
    if (overlapX > 0 && y + h > o.y - 4) h = Math.max(b.h + 4, o.y - 4 - y);
  }
  const base = b.name.replace(/_\d+$/, "").replace(/^(cover|slide|end|all)_/, "");
  const lineH = b.size * (b.lineHeight || 1.2);
  const linesFit = Math.max(1, Math.floor(h / lineH));
  const perLine = Math.max(4, Math.floor(w / (b.size * 0.52)));
  return {
    box: { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) },
    kind: b.lines >= 2 || base === "body" ? "paragraph" : "short_text",
    limit: Math.max(8, Math.round(perLine * linesFit * 0.85)),
    guidance: GUIDANCE[base] || "",
    style: {
      size: b.size,
      minSize: Math.max(10, Math.round(b.size * 0.5)),
      weight: b.weight,
      color: b.color,
      align: b.align,
      valign: b.y > height * 0.7 ? "bottom" : "top",
      lineHeight: b.lineHeight || 1.2,
    },
  };
}
