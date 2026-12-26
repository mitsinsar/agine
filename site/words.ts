import { inside, type Point } from "./flight.ts";

/** Points inside the letters of an element, as they stand on the page, measured from `origin`. */
export function letters(of: HTMLElement, origin: { left: number; top: number }, step = 1.5): Point[] {
  const box = of.getBoundingClientRect(), style = getComputedStyle(of), c = document.createElement("canvas"), pen = c.getContext("2d", { willReadFrequently: true })!;
  c.width = Math.ceil(box.width) + 4; c.height = Math.ceil(box.height) + 8;
  pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const text = of.firstChild as Text, range = document.createRange(), up = pen.measureText("x").fontBoundingBoxAscent;
  // letter by letter, because a word like "two-handed" can go on in the next line
  for (const letter of text.data.matchAll(/\S/gu)) {
    range.setStart(text, letter.index); range.setEnd(text, letter.index + letter[0].length);
    const r = range.getBoundingClientRect();
    pen.fillText(letter[0], r.left - box.left, r.top - box.top + up);
  }
  const tall = parseFloat(style.lineHeight) || box.height;
  return inside(pen.getImageData(0, 0, c.width, c.height).data, c.width, c.height, step, tall).map(([x, y]) => [x + box.left - origin.left, y + box.top - origin.top]);
}
