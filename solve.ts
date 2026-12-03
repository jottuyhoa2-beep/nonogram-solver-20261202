// One puzzle's solve: propagation, line probing, then depth-first search,
// all inside a deterministic work budget (counted in line solves, never in
// wall time). A puzzle that runs out of budget keeps its partial grid, the
// unknown cells written empty, so the answer is always in the stated format
// even when the puzzle itself is not solved.

import { UNKNOWN } from './line.ts';
import type { WorkBudget } from './propagate.ts';
import type { Puzzle } from './puzzle.ts';
import { DEFAULT_OPTIONS, Searcher } from './search.ts';
import type { SearchOptions, SearchStats } from './search.ts';

export interface PuzzleResult {
  grid: Int8Array;
  solved: boolean;
  stats: SearchStats;
}

/**
 * Solve one puzzle. `workLimit` is this puzzle's share of the set's work
 * budget; the search stops when the budget is spent, never later.
 */
export function solvePuzzle(
  puzzle: Puzzle,
  workLimit: number,
  opts: SearchOptions = DEFAULT_OPTIONS,
): PuzzleResult {
  const { width, height } = puzzle;
  const grid = new Int8Array(width * height); // all UNKNOWN
  const budget: WorkBudget = { used: 0, limit: workLimit };
  const searcher = new Searcher(width, height, opts);
  const stats = searcher.solve(puzzle, grid, budget);
  if (!stats.solved) {
    // A partial grid still answers in the stated format: unknowns read empty.
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) grid[i] = 2;
  }
  return { grid, solved: stats.solved, stats };
}

/**
 * A puzzle's work budget from its size, by tier. Small puzzles solve in a
 * few hundred line solves; mid-size ones need tens of thousands; the big
 * ones get a bounded share so an unsolved one cannot eat the set's wall.
 * The budgets sum to about 370k line solves a set, roughly 16 seconds on
 * one CPU here, well inside the 60-second wall with room for a slower
 * grader. The budget is counted work, never wall time, so the run stays
 * deterministic.
 */
export function workBudgetFor(puzzle: Puzzle): number {
  const side = Math.max(puzzle.width, puzzle.height);
  if (side <= 30) return 10000;
  if (side <= 50) return 250000;
  return 12000;
}
