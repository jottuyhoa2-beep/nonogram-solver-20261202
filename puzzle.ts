// Reading puzzle.txt and writing solution.txt, and checking a finished grid
// against every clue. puzzle.txt's form is the kit generator's header:
// "<width> <height>", then one line of block lengths a row, top to bottom,
// then one a column, left to right; an empty line's clue is "0".

import { FILLED } from './line.ts';

export interface Puzzle {
  width: number;
  height: number;
  rows: number[][];
  cols: number[][];
}

/** Parse a puzzle.txt text. Throws on a malformed file. */
export function parsePuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(/\s+/).map(Number);
  const clue = (l: string): number[] => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  if (rows.length !== height || cols.length !== width) throw new Error('puzzle.txt has the wrong number of clue lines');
  return { width, height, rows, cols };
}

/** solution.txt's text for a grid: '#' filled, '.' anything else. */
export function gridText(puzzle: Puzzle, grid: Int8Array): string {
  const { width, height } = puzzle;
  const out: string[] = [];
  for (let y = 0; y < height; y++) {
    let row = '';
    for (let x = 0; x < width; x++) row += grid[y * width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

/** The block lengths of one line of cells (FILLED or not). */
export function lineClue(cells: Int8Array): number[] {
  const out: number[] = [];
  let run = 0;
  for (let c = 0; c < cells.length; c++) {
    if (cells[c] === FILLED) run++;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

const sameClue = (a: number[], b: number[]): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/** Whether a full grid (no unknown cells) satisfies every clue. */
export function verifyGrid(puzzle: Puzzle, grid: Int8Array): boolean {
  const { width, height, rows, cols } = puzzle;
  const buf = new Int8Array(Math.max(width, height));
  for (let y = 0; y < height; y++) {
    if (!sameClue(lineClue(grid.subarray(y * width, (y + 1) * width)), rows[y])) return false;
  }
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) buf[y] = grid[y * width + x];
    if (!sameClue(lineClue(buf.subarray(0, height)), cols[x])) return false;
  }
  return true;
}
