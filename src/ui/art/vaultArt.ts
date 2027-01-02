/**
 * vaultArt: the Night Safe standing open, at the top of the Welcome Back
 * pop-up. The pile of gold is as high as the safe got full.
 *
 * One small canvas that CSS shows at 2x (phones) or 3x. `still` draws the
 * finished pile at once; otherwise the bars land one by one and then it stops.
 */
import { Pen } from './pixelKit';

const W = 176;
const H = 70;
const CX = 88; // the safe's round mouth
const CY = 33;
const MOUTH = 26;

/** Gold bars, bottom row first and from the middle out: where each one lies. */
const BAR_W = 11;
const BARS: readonly (readonly [number, number])[] = [5, 4, 5, 4, 3].flatMap((n, row) =>
  Array.from({ length: n }, (_, i) => i - (n - 1) / 2)
    .sort((a, b) => Math.abs(a) - Math.abs(b))
    .map((at) => [Math.round(CX + at * BAR_W - BAR_W / 2), CY + 1 - row * 5] as const));

function room(p: Pen): void {
  // Stone wall
  p.rect(0, 0, W, H, '#241c22');
  for (let y = 0; y < H; y += 10) {
    for (let x = (y / 10) % 2 ? 0 : -10; x < W; x += 20) {
      p.rect(x, y, 19, 9, '#33282e');
      p.rect(x, y, 19, 1, '#41343a');
    }
  }
  // Deposit boxes
  for (let y = 4; y < 62; y += 10) {
    for (let x = 128; x < 174; x += 15) {
      p.rect(x, y, 14, 9, '#0d0a0c');
      p.rect(x + 1, y + 1, 12, 7, '#76818c');
      p.rect(x + 1, y + 1, 12, 1, '#aab4be');
      p.rect(x + 9, y + 4, 2, 2, '#f0c674');
      p.rect(x + 3, y + 4, 4, 1, '#4a525b');
    }
  }
  // The safe's mouth, its bolts and the shelf inside
  p.disc(CX, CY, 33, '#0d0a0c');
  p.disc(CX, CY, 31, '#8f9aa6');
  p.disc(CX, CY, 30, '#5d6670');
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    p.rect(CX + Math.cos(a) * 28.5 - .5, CY + Math.sin(a) * 28.5 - .5, 2, 2, '#e3e9ee');
  }
  p.disc(CX, CY, MOUTH + 1, '#1a0e06');
  p.disc(CX, CY, MOUTH, '#3a1c0c');
  p.disc(CX, CY - 4, 19, '#4f2a10');
  p.rect(CX - MOUTH + 1, CY + 6, MOUTH * 2 - 1, 2, '#8f9aa6');
  // The door, swung open to the left
  p.rect(53, 16, 7, 4, '#5d6670');
  p.rect(53, 46, 7, 4, '#5d6670');
  p.disc(30, CY, 21, '#0d0a0c', 32);
  p.disc(31, CY, 19, '#5d6670', 31);
  p.disc(28, CY, 18, '#aab4be', 31);
  p.disc(28, CY, 15, '#76818c', 27);
  p.disc(28, CY, 11, '#8f9aa6', 19);
  for (const [x, y] of [[0, -15], [0, 15], [-8, 0], [8, 0], [-6, -10], [6, 10], [6, -10], [-6, 10]] as const) {
    p.line(27, CY - 1, 27 + x, CY - 1 + y, '#f0c674', 2);
    p.rect(26 + x, CY - 2 + y, 4, 4, '#a8742a');
    p.rect(27 + x, CY - 1 + y, 2, 2, '#fff1c4');
  }
  p.disc(28, CY, 4, '#a8742a');
  p.disc(28, CY, 2, '#fff1c4');
}

/** One bar, cut off where it would stick out of the round mouth. */
function bar(p: Pen, x: number, y: number): void {
  for (let j = 0; j < 5; j++) {
    for (let i = 0; i < BAR_W; i++) {
      if ((x + i - CX) ** 2 + (y + j - CY) ** 2 > MOUTH * MOUTH) continue;
      const edge = j === 4 || i === 0 || i === BAR_W - 1;
      p.rect(x + i, y + j, 1, 1, edge ? '#8a5a14' : j === 0 ? '#fff1c4' : j === 1 ? '#ffd76a' : '#f0c674');
    }
  }
}

function glint(p: Pen, x: number, y: number): void {
  p.rect(x, y - 2, 1, 5, '#fff');
  p.rect(x - 2, y, 5, 1, '#fff');
}

/** `full` runs 0 to 1. Any cash at all shows at least one bar. */
export function vaultArt(full: number, still: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  canvas.setAttribute('aria-hidden', 'true');
  const p = new Pen(canvas.getContext('2d')!);
  room(p);

  const count = full <= 0 ? 0 : Math.max(1, Math.floor(Math.min(1, full) * BARS.length));
  let laid = 0;
  const lay = (): void => {
    const [x, y] = BARS[laid++]!;
    bar(p, x, y);
    if (laid === count) {
      glint(p, x + 3, y + 1);
      if (count > 9) glint(p, CX + 11, CY - 5);
    }
  };
  if (still) while (laid < count) lay();
  else if (count) {
    const timer = window.setInterval(() => {
      lay();
      if (laid >= count) window.clearInterval(timer);
    }, 40);
  }
  return canvas;
}
