// Nonogram solver entrypoint: answers every instance of a set in one run.
//
// Input:  /input/<id>/puzzle.txt for each instance id (MAKEFUN_INPUT_DIR
//         overrides /input for local runs).
// Output: /output/<id>/solution.txt, one line a row of '#' and '.' cells
//         (MAKEFUN_OUTPUT_DIR overrides /output for local runs).
//
// Deterministic: the search is budgeted by counted work (line solves and
// nodes), never by the wall clock, and every choice follows a fixed order,
// so two executions on the same set write the same bytes.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gridText, parsePuzzle } from './puzzle.ts';
import { solvePuzzle, workBudgetFor } from './solve.ts';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

for (const id of readdirSync(I).sort()) {
  const puzzle = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const { grid } = solvePuzzle(puzzle, workBudgetFor(puzzle));
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
