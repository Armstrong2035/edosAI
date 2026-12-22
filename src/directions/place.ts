/**
 * The place of an element on the 1080x1350 canvas, for a theme that puts each element by hand
 * and turns some of them, such as Scrapbook and Whiteboard.
 */

/** The place of an element on the canvas, and its turn in degrees. */
export interface Place {
  left: number;
  top: number;
  width: number;
  height: number;
  turn?: number;
}

export function placeStyle(place: Place): string {
  const turn = place.turn ? `;transform:rotate(${place.turn}deg)` : "";
  return `left:${place.left}px;top:${place.top}px;width:${place.width}px;height:${place.height}px${turn}`;
}

/**
 * The extra height that a turned auto-fit box needs. Auto-fit measures the text with
 * getBoundingClientRect, which includes each turn of the box and of the element that holds it.
 * A turned box thus measures taller by its width times the sine of the turn.
 */
export function turnAllowance(width: number, turnDegrees: number): number {
  return Math.ceil(width * Math.abs(Math.sin(turnDegrees * (Math.PI / 180))));
}
