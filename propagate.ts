// Fixed-point line propagation: solve every row and column exactly, again
// and again, until no line changes a cell. A line is revisited only after one
// of its cells changed, so each pass touches only dirty lines.
//
// Work is counted in line solves, never in wall time, so a run's behaviour
// depends only on the puzzle and the budget, never on the machine's speed:
// two executions always write the same bytes.

import { EMPTY, FILLED, LineSolver, UNKNOWN } from './line.ts';
import type { Puzzle } from './puzzle.ts';

export type PropStatus = 'solved' | 'stuck' | 'contradiction' | 'budget';

/** Whether a fully known line's filled runs are exactly its clue. */
export function lineMatches(line: Int8Array, clue: number[]): boolean {
  let bi = 0;
  let run = 0;
  for (let c = 0; c < line.length; c++) {
    if (line[c] === FILLED) {
      run++;
    } else {
      if (run > 0) {
        if (bi >= clue.length || clue[bi] !== run) return false;
        bi++;
        run = 0;
      }
    }
  }
  if (run > 0) {
    if (bi >= clue.length || clue[bi] !== run) return false;
    bi++;
  }
  return bi === clue.length;
}

/** A deterministic work budget, shared by a whole puzzle's phases. */
export interface WorkBudget {
  used: number;
  limit: number;
}

export class Propagator {
  private solver: LineSolver;
  private rowBuf: Int8Array;
  private colBuf: Int8Array;
  private rowOut: Int8Array;
  private colOut: Int8Array;
  private rowDirty: Uint8Array;
  private colDirty: Uint8Array;
  private queue: Int32Array;
  private maxDim: number;

  constructor(maxW: number, maxH: number) {
    this.maxDim = Math.max(maxW, maxH);
    this.solver = new LineSolver(this.maxDim, this.maxDim);
    this.rowBuf = new Int8Array(maxW);
    this.colBuf = new Int8Array(maxH);
    this.rowOut = new Int8Array(maxW);
    this.colOut = new Int8Array(maxH);
    this.rowDirty = new Uint8Array(maxH);
    this.colDirty = new Uint8Array(maxW);
    // A line is queued each time one of its cells changes, so the queue can
    // hold up to two entries per cell change plus the initial lines.
    this.queue = new Int32Array(2 * maxW * maxH + maxW + maxH);
  }

  /**
   * Line solving to a fixed point on `grid` (changed in place). Lines are
   * encoded in the queue as y for a row and height+x for a column.
   * With `seeds` (grid indices) only those cells' rows and columns start
   * dirty: a trial that changed one cell of a grid already at a fixed point
   * needs nothing else. With no seeds every line starts dirty.
   */
  propagate(puzzle: Puzzle, grid: Int8Array, budget: WorkBudget, seeds: number[] | null = null): PropStatus {
    const { width: W, height: H, rows, cols } = puzzle;
    const { rowDirty, colDirty, queue } = this;
    rowDirty.fill(0, 0, H);
    colDirty.fill(0, 0, W);
    let qh = 0;
    let qt = 0;
    if (seeds === null) {
      rowDirty.fill(1, 0, H);
      colDirty.fill(1, 0, W);
      for (let y = 0; y < H; y++) queue[qt++] = y;
      for (let x = 0; x < W; x++) queue[qt++] = H + x;
    } else {
      for (const cell of seeds) {
        const y = (cell / W) | 0;
        const x = cell % W;
        if (!rowDirty[y]) {
          rowDirty[y] = 1;
          queue[qt++] = y;
        }
        if (!colDirty[x]) {
          colDirty[x] = 1;
          queue[qt++] = H + x;
        }
      }
    }
    while (qh < qt) {
      const id = queue[qh++];
      if (id < H) {
        const y = id;
        rowDirty[y] = 0;
        let unknown = 0;
        for (let x = 0; x < W; x++) {
          this.rowBuf[x] = grid[y * W + x];
          if (this.rowBuf[x] === UNKNOWN) unknown++;
        }
        if (unknown === 0) {
          // Fully known: the last cell was set by a column, so the row was
          // never checked against its own clue with these values.
          if (!lineMatches(this.rowBuf.subarray(0, W), rows[y])) return 'contradiction';
          continue;
        }
        if (++budget.used > budget.limit) return 'budget';
        const a = this.solver.analyze(this.rowBuf.subarray(0, W), rows[y]);
        if (!this.solver.forced(a, this.rowOut.subarray(0, W))) return 'contradiction';
        for (let x = 0; x < W; x++) {
          if (this.rowOut[x] !== this.rowBuf[x] && this.rowOut[x] !== UNKNOWN) {
            grid[y * W + x] = this.rowOut[x];
            if (!colDirty[x]) {
              colDirty[x] = 1;
              queue[qt++] = H + x;
            }
          }
        }
      } else {
        const x = id - H;
        colDirty[x] = 0;
        let unknown = 0;
        for (let y = 0; y < H; y++) {
          this.colBuf[y] = grid[y * W + x];
          if (this.colBuf[y] === UNKNOWN) unknown++;
        }
        if (unknown === 0) {
          if (!lineMatches(this.colBuf.subarray(0, H), cols[x])) return 'contradiction';
          continue;
        }
        if (++budget.used > budget.limit) return 'budget';
        const a = this.solver.analyze(this.colBuf.subarray(0, H), cols[x]);
        if (!this.solver.forced(a, this.colOut.subarray(0, H))) return 'contradiction';
        for (let y = 0; y < H; y++) {
          if (this.colOut[y] !== this.colBuf[y] && this.colOut[y] !== UNKNOWN) {
            grid[y * W + x] = this.colOut[y];
            if (!rowDirty[y]) {
              rowDirty[y] = 1;
              queue[qt++] = y;
            }
          }
        }
      }
    }
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
    return 'solved';
  }

  /** The line solver, for the search's own line analyses. */
  lineSolver(): LineSolver {
    return this.solver;
  }

  /** A row's cells copied out of the grid, and a column's. */
  rowLine(grid: Int8Array, W: number, y: number, out: Int8Array): void {
    for (let x = 0; x < W; x++) out[x] = grid[y * W + x];
  }
  colLine(grid: Int8Array, W: number, H: number, x: number, out: Int8Array): void {
    for (let y = 0; y < H; y++) out[y] = grid[y * W + x];
  }
}

export { FILLED, EMPTY, UNKNOWN };
