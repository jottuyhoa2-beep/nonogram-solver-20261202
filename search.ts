// Depth-first search over a nonogram, with probing at every node.
//
// At each node the grid is first line-solved to a fixed point, then probed:
// every unknown cell is tried both ways, each trial propagated from the one
// changed cell. A value that contradicts is ruled out, and the cells both
// trials agree on are fixed. Probing at every node is what cracks puzzles
// that plain propagation leaves stuck: it turns guesses into deductions
// before the search ever branches.
//
// Branching picks the line with the fewest unknown cells. When that line
// has only a handful of placements the search branches on the placements
// (a whole line at once); otherwise it branches on one cell of the line,
// most likely value first by the line's fill fractions.
//
// Every limit is a count of work (line solves, nodes, probe passes), never a
// clock reading, so two runs on the same puzzle behave identically.

import { EMPTY, FILLED, UNKNOWN } from './line.ts';
import type { LineAnalysis } from './line.ts';
import { Propagator } from './propagate.ts';
import type { PropStatus, WorkBudget } from './propagate.ts';
import type { Puzzle } from './puzzle.ts';

export interface SearchOptions {
  /** Branch on a line's placements when it has at most this many. */
  maxPlacements: number;
  /** Probe passes at one search node (each pass must fix a cell). */
  probePasses: number;
  /** Line solves probing may spend at one search node. */
  probeWorkPerNode: number;
  /** Max search nodes for one puzzle. */
  nodeLimit: number;
}

export const DEFAULT_OPTIONS: SearchOptions = {
  maxPlacements: 8,
  probePasses: 6,
  probeWorkPerNode: 60000,
  nodeLimit: 20000,
};

export interface SearchStats {
  solved: boolean;
  work: number;
  nodes: number;
  probed: number;
}

export class Searcher {
  private prop: Propagator;
  private lineBuf: Int8Array;
  private outBuf: Int8Array;
  private fracBuf: Float64Array;
  private opts: SearchOptions;
  private nodes = 0;
  private probePassesUsed = 0;

  constructor(maxW: number, maxH: number, opts: SearchOptions = DEFAULT_OPTIONS) {
    this.prop = new Propagator(maxW, maxH);
    this.lineBuf = new Int8Array(Math.max(maxW, maxH));
    this.outBuf = new Int8Array(Math.max(maxW, maxH));
    this.fracBuf = new Float64Array(Math.max(maxW, maxH));
    this.opts = opts;
  }

  /** Solve `puzzle` into `grid` (changed in place, all unknown at entry). */
  solve(puzzle: Puzzle, grid: Int8Array, budget: WorkBudget): SearchStats {
    this.nodes = 0;
    this.probePassesUsed = 0;
    const startWork = budget.used;
    const solved = this.dfs(puzzle, grid, budget);
    return { solved, work: budget.used - startWork, nodes: this.nodes, probed: this.probePassesUsed };
  }

  /** Depth-first search. On success `grid` holds the solution. */
  private dfs(puzzle: Puzzle, grid: Int8Array, budget: WorkBudget): boolean {
    if (this.nodes >= this.opts.nodeLimit) return false;
    if (budget.used > budget.limit) return false;
    this.nodes++;
    const st = this.prop.propagate(puzzle, grid, budget);
    if (st === 'solved') return true;
    if (st !== 'stuck') return false;
    const pst = this.probeCells(puzzle, grid, budget);
    if (pst === 'solved') return true;
    if (pst !== 'stuck') return false;
    const branch = this.chooseBranch(puzzle, grid);
    if (!branch) return false;
    if (branch.placements) {
      for (const starts of branch.placements) {
        const trial = grid.slice();
        this.applyPlacement(trial, puzzle, branch.isRow, branch.index, starts);
        if (this.dfs(puzzle, trial, budget)) {
          grid.set(trial);
          return true;
        }
        if (budget.used > budget.limit) return false;
      }
      return false;
    }
    for (const v of branch.cellFirst === FILLED ? [FILLED, EMPTY] : [EMPTY, FILLED]) {
      const trial = grid.slice();
      trial[branch.cell] = v;
      if (this.dfs(puzzle, trial, budget)) {
        grid.set(trial);
        return true;
      }
      if (budget.used > budget.limit) return false;
    }
    return false;
  }

  /**
   * Cell probing on `grid` (changed in place), which must already be at a
   * fixed point. Each unknown cell is tried filled and empty; a contradicting
   * trial rules its value out, and the cells both trials agree on are fixed.
   * Returns the status reached: 'solved', 'stuck', 'contradiction' or
   * 'budget'. Probing stops early when its per-node work share is spent.
   */
  private probeCells(puzzle: Puzzle, grid: Int8Array, budget: WorkBudget): PropStatus {
    const nodeStartWork = budget.used;
    const cap = nodeStartWork + this.opts.probeWorkPerNode;
    for (let pass = 0; pass < this.opts.probePasses; pass++) {
      let changed = false;
      for (let cell = 0; cell < grid.length; cell++) {
        if (grid[cell] !== UNKNOWN) continue;
        if (budget.used > cap || budget.used > budget.limit) return 'stuck';
        const trialA = grid.slice();
        trialA[cell] = FILLED;
        const stA = this.prop.propagate(puzzle, trialA, budget, [cell]);
        if (stA === 'budget') return 'budget';
        if (stA === 'solved') {
          grid.set(trialA);
          return 'solved';
        }
        const trialB = grid.slice();
        trialB[cell] = EMPTY;
        const stB = this.prop.propagate(puzzle, trialB, budget, [cell]);
        if (stB === 'budget') return 'budget';
        if (stB === 'solved' && stA === 'contradiction') {
          grid.set(trialB);
          return 'solved';
        }
        if (stA === 'contradiction' && stB === 'contradiction') return 'contradiction';
        if (stA === 'contradiction') {
          grid.set(trialB);
          changed = true;
          continue;
        }
        if (stB === 'contradiction') {
          grid.set(trialA);
          changed = true;
          continue;
        }
        // Both trials stall: fix the cells they agree on, then re-solve.
        const agreed: number[] = [];
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && trialA[i] !== UNKNOWN && trialA[i] === trialB[i]) {
            grid[i] = trialA[i];
            agreed.push(i);
          }
        }
        if (agreed.length > 0) {
          changed = true;
          const rst = this.prop.propagate(puzzle, grid, budget, agreed);
          if (rst === 'solved') return 'solved';
          if (rst !== 'stuck') return rst;
        }
      }
      this.probePassesUsed++;
      if (!changed) return 'stuck';
      if (budget.used > cap || budget.used > budget.limit) return 'stuck';
    }
    return 'stuck';
  }

  /** The branch for a stuck grid: the most constrained line's placements,
   *  or one of its cells when the line has too many placements. */
  private chooseBranch(
    puzzle: Puzzle,
    grid: Int8Array,
  ): { isRow: boolean; index: number; placements: number[][] | null; cell: number; cellFirst: number } | null {
    const { width: W, height: H, rows, cols } = puzzle;
    // The line with the fewest unknown cells (no DP: just count).
    let bestIsRow = true;
    let bestIndex = 0;
    let bestUnknown = Infinity;
    for (let y = 0; y < H; y++) {
      let n = 0;
      for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) n++;
      if (n > 0 && n < bestUnknown) {
        bestUnknown = n;
        bestIsRow = true;
        bestIndex = y;
      }
    }
    for (let x = 0; x < W; x++) {
      let n = 0;
      for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) n++;
      if (n > 0 && n < bestUnknown) {
        bestUnknown = n;
        bestIsRow = false;
        bestIndex = x;
      }
    }
    if (bestUnknown === Infinity) return null;
    const lineLen = bestIsRow ? W : H;
    const clue = bestIsRow ? rows[bestIndex] : cols[bestIndex];
    this.readLine(grid, puzzle, bestIsRow, bestIndex, lineLen);
    const solver = this.prop.lineSolver();
    const a = solver.analyze(this.lineBuf.subarray(0, lineLen), clue, true);
    if (a.total >= 2 && a.total <= this.opts.maxPlacements) {
      const placements = solver.enumerate(a, this.opts.maxPlacements);
      if (placements) {
        return {
          isRow: bestIsRow,
          index: bestIndex,
          placements: this.orderPlacements(a, placements, lineLen),
          cell: -1,
          cellFirst: FILLED,
        };
      }
    }
    // One cell: the unknown cell whose fill fraction is closest to a half,
    // most likely value first.
    solver.fillFractions(a, this.fracBuf);
    let cell = -1;
    let bestGap = Infinity;
    let cellFirst = FILLED;
    for (let c = 0; c < lineLen; c++) {
      if (this.lineBuf[c] !== UNKNOWN) continue;
      const gap = Math.abs(this.fracBuf[c] - 0.5);
      if (gap < bestGap) {
        bestGap = gap;
        cell = bestIsRow ? bestIndex * W + c : c * W + bestIndex;
        cellFirst = this.fracBuf[c] >= 0.5 ? FILLED : EMPTY;
      }
    }
    if (cell < 0) return null;
    return { isRow: bestIsRow, index: bestIndex, placements: null, cell, cellFirst };
  }

  /** Order placements by agreement with the line's fill fractions, most
   *  likely first. Ties keep enumeration order (sort is stable). */
  private orderPlacements(a: LineAnalysis, placements: number[][], lineLen: number): number[][] {
    const solver = this.prop.lineSolver();
    const frac = this.fracBuf;
    solver.fillFractions(a, frac);
    const scored = placements.map((starts) => {
      const cells = new Int8Array(lineLen);
      starts.forEach((s, j) => {
        for (let c = s; c < s + a.clue[j]; c++) cells[c] = FILLED;
      });
      let score = 0;
      for (let c = 0; c < lineLen; c++) score += cells[c] === FILLED ? frac[c] : 1 - frac[c];
      return { starts, score };
    });
    scored.sort((p, q) => q.score - p.score);
    return scored.map((s) => s.starts);
  }

  /** Copy one line of the grid into lineBuf. */
  private readLine(grid: Int8Array, puzzle: Puzzle, isRow: boolean, index: number, lineLen: number): void {
    const { width: W } = puzzle;
    if (isRow) {
      for (let c = 0; c < lineLen; c++) this.lineBuf[c] = grid[index * W + c];
    } else {
      for (let c = 0; c < lineLen; c++) this.lineBuf[c] = grid[c * W + index];
    }
  }

  /** Set a line's cells from a placement: blocks filled, the rest empty. */
  private applyPlacement(grid: Int8Array, puzzle: Puzzle, isRow: boolean, index: number, starts: number[]): void {
    const { width: W, height: H, rows, cols } = puzzle;
    const clue = isRow ? rows[index] : cols[index];
    const L = isRow ? W : H;
    const cells = this.outBuf;
    cells.fill(EMPTY, 0, L);
    starts.forEach((s, j) => {
      for (let c = s; c < s + clue[j]; c++) cells[c] = FILLED;
    });
    if (isRow) {
      for (let c = 0; c < L; c++) grid[index * W + c] = cells[c];
    } else {
      for (let c = 0; c < L; c++) grid[c * W + index] = cells[c];
    }
  }
}
