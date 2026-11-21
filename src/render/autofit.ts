export interface FitMeasurement {
  slot: string;
  startFontSize: number;
  finalFontSize: number;
  minFontSize: number;
  fits: boolean;
  contentHeight: number;
  boxHeight: number;
  chars: number;
}

/**
 * The auto-fit + overflow pass, as a source string evaluated in the page.
 *
 * It is a string rather than a function reference on purpose: bundlers in the
 * toolchain (esbuild via tsx, and anything with keepNames on) rewrite function
 * declarations to reference helpers like `__name`, which do not exist inside
 * the browser context and throw at evaluate time. A plain expression string is
 * immune to that.
 *
 * What it does: every template marks its text regions with `data-autofit`.
 * Each is a fixed-height, overflow-hidden box holding exactly one child. We
 * shrink the box's font-size until the child fits, stopping at the per-slot
 * floor in `data-fit-min`. Templates use unitless line-heights, so line
 * spacing scales with font-size on its own.
 *
 * The returned measurements double as the DOM overflow check: anything with
 * `fits: false` is real spillover the design cannot absorb.
 */
export const AUTOFIT_SOURCE = `(() => {
  var results = [];
  var boxes = Array.prototype.slice.call(document.querySelectorAll('[data-autofit]'));

  for (var i = 0; i < boxes.length; i++) {
    var box = boxes[i];

    // Blocks belonging to other slide roles are display:none — they render nothing.
    if (box.getClientRects().length === 0) continue;

    var content = box.firstElementChild;
    if (!content) continue;

    var slot = box.dataset.slot || 'unknown';
    var min = parseFloat(box.dataset.fitMin || '18');
    var start = parseFloat(window.getComputedStyle(box).fontSize);

    // data-fit-measure="lines" measures the height of the line boxes. The
    // default, scrollHeight, also counts the full ascent and descent of the
    // font, so text with a tight line height (0.9, 1.06) never fits a box of
    // its own height. Imported designs use "lines". Older templates keep the
    // default, so that they render exactly as before.
    var lines = box.dataset.fitMeasure === 'lines';
    var contentHeight = function () {
      return lines ? content.getBoundingClientRect().height : content.scrollHeight;
    };
    var overflows = function () {
      return contentHeight() > box.clientHeight + 1 ||
             content.scrollWidth > box.clientWidth + 1;
    };
    var apply = function (size) { box.style.fontSize = size + 'px'; };

    var final = start;

    if (overflows()) {
      var lo = min;
      var hi = start;
      apply(lo);

      if (!overflows()) {
        // Largest size that fits, by bisection between the floor and design size.
        for (var step = 0; step < 14; step++) {
          var mid = (lo + hi) / 2;
          apply(mid);
          if (overflows()) hi = mid; else lo = mid;
        }
        final = Math.floor(lo * 10) / 10;
      } else {
        final = min;
      }
      apply(final);
    }

    results.push({
      slot: slot,
      startFontSize: Math.round(start * 10) / 10,
      finalFontSize: Math.round(final * 10) / 10,
      minFontSize: min,
      fits: !overflows(),
      contentHeight: contentHeight(),
      boxHeight: box.clientHeight,
      chars: (content.textContent || '').trim().length
    });
  }

  return results;
})()`;
