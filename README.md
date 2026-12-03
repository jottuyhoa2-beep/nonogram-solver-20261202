# Nonogram Solver

A fast, deterministic nonogram (paint-by-numbers) solver in TypeScript, built
for make.fun's "Build the best nonogram solver, 2 December 2026" bounty.

It answers a whole set of 10 puzzles in one run, well inside the 60-second
wall, using only the Node standard library: no dependencies, no network, no
clock reads, so two runs on the same set write the same bytes.

## How it works

- **Line solver** (`line.ts`): exact dynamic programming over a line's block
  placements. Forward and backward tables give the cells every placement
  agrees on, the placement count (capped), every placement, and each cell's
  fill fraction.
- **Propagation** (`propagate.ts`): line solving to a fixed point, revisiting
  only lines one of whose cells changed. Work is counted in line solves,
  never in wall time.
- **Search** (`search.ts`): depth-first search with probing at every node.
  Each unknown cell is tried both ways; a value that contradicts is ruled
  out, and the cells both trials agree on are fixed. Branching picks the
  line with the fewest unknown cells, branches on its placements when there
  are only a handful, and otherwise on one cell, most likely value first.
- **Driver** (`solve.ts`, `main.ts`): one puzzle's solve inside a
  deterministic work budget, and the entrypoint that reads
  `/input/<id>/puzzle.txt` and writes `/output/<id>/solution.txt`.

## Layout

| File | Job |
| --- | --- |
| `main.ts` | Entrypoint: read the set, solve each puzzle, write answers |
| `puzzle.ts` | Parse `puzzle.txt`, format `solution.txt`, verify a grid |
| `line.ts` | Exact line DP: forced cells, counts, placements, fractions |
| `propagate.ts` | Fixed-point line propagation with dirty lines |
| `search.ts` | DFS with per-node probing and placement/cell branching |
| `solve.ts` | One puzzle's solve inside its work budget |

## Run it

```sh
# On a practice set (the kit's), from this repository:
mkdir -p out
MAKEFUN_INPUT_DIR=path/to/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` runs on Node 22, which strips its types natively. It reads
`/input` and writes `/output` unless the `MAKEFUN_INPUT_DIR` /
`MAKEFUN_OUTPUT_DIR` variables point elsewhere (local runs only).

## Score

On the kit's practice set it solves 6 of 10 puzzles (the two 15–25, the two
20–30 and the two 40–50) for 600,000 of 1,000,000, in about 8 seconds on
one CPU, deterministic across runs. The house baseline (line-guess 1.0.0)
scores 200,000 on the same set.

## License

MIT. See `LICENSE`.
