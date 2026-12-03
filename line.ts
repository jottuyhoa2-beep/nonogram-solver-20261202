// Line analysis for one nonogram line: exact DP over the block placements that
// fit the line's clue and its already-known cells.
//
// A line is an array of cells, 0 unknown, 1 filled, 2 empty, and a clue is the
// block lengths. Two tables are built once per analysis and shared by every
// query on that line:
//
//   pref[j][i]  the first j blocks fit inside cells [0, i)
//   suff[j][i]  blocks j..k-1 fit inside cells [i, L)
//
// and two capped counting tables, fcnt / bcnt, the same tables with placement
// counts instead of booleans (capped so they never overflow). From them:
// forced cells (a cell every placement agrees on), the total placement count,
// every placement (enumerated, capped), and each cell's fill fraction.

export const UNKNOWN = 0;
export const FILLED = 1;
export const EMPTY = 2;

/** One analysis of a line. The tables are views into the solver's scratch
 *  buffers and stay valid only until the next analyze() call. */
export interface LineAnalysis {
  L: number;
  k: number;
  clue: number[];
  line: Int8Array;
  pref: Uint8Array; // (k+1) x (L+1), row j at j*(L+1)
  suff: Uint8Array; // (k+1) x (L+2), row j at j*(L+2)
  fcnt: Float64Array; // (k+1) x (L+1)
  bcnt: Float64Array; // (k+1) x (L+2)
  total: number; // placements, capped at cap+1
}

const COUNT_CAP = 1e15;

export class LineSolver {
  private maxL: number;
  private maxK: number;
  private pref: Uint8Array;
  private suff: Uint8Array;
  private fcnt: Float64Array;
  private bcnt: Float64Array;
  private emptyPref: Int32Array;
  private filledPref: Int32Array;
  private analysis: LineAnalysis;

  constructor(maxL: number, maxK: number) {
    this.maxL = maxL;
    this.maxK = maxK;
    this.pref = new Uint8Array((maxK + 1) * (maxL + 1));
    this.suff = new Uint8Array((maxK + 1) * (maxL + 2));
    this.fcnt = new Float64Array((maxK + 1) * (maxL + 1));
    this.bcnt = new Float64Array((maxK + 1) * (maxL + 2));
    this.emptyPref = new Int32Array(maxL + 1);
    this.filledPref = new Int32Array(maxL + 1);
    this.analysis = {
      L: 0, k: 0, clue: [], line: new Int8Array(0),
      pref: this.pref, suff: this.suff, fcnt: this.fcnt, bcnt: this.bcnt, total: 0,
    };
  }

  /**
   * Build the tables for `line` against `clue`. `line` is read, never written.
   * With `counts` false only the boolean tables are built (propagation needs
   * no placement counts); with it true the capped counting tables are too.
   */
  analyze(line: Int8Array, clue: number[], counts = false): LineAnalysis {
    const L = line.length;
    const k = clue.length;
    const W1 = L + 1;
    const W2 = L + 2;
    const pref = this.pref;
    const suff = this.suff;
    const fcnt = this.fcnt;
    const bcnt = this.bcnt;
    const emptyPref = this.emptyPref;
    const filledPref = this.filledPref;

    for (let i = 0; i < L; i++) {
      emptyPref[i + 1] = emptyPref[i] + (line[i] === EMPTY ? 1 : 0);
      filledPref[i + 1] = filledPref[i] + (line[i] === FILLED ? 1 : 0);
    }

    // pref[0][i]: no block yet, so no filled cell in [0, i).
    for (let i = 0; i <= L; i++) {
      const v = filledPref[i] === 0 ? 1 : 0;
      pref[i] = v;
      if (counts) fcnt[i] = v;
    }
    for (let j = 1; j <= k; j++) {
      const len = clue[j - 1];
      const row = j * W1;
      const prev = (j - 1) * W1;
      for (let i = 0; i <= L; i++) {
        let ok = 0;
        let cnt = 0;
        // Cell i-1 is a gap: first j blocks already fit in [0, i-1).
        if (i > 0 && line[i - 1] !== FILLED && pref[row + i - 1] === 1) {
          ok = 1;
          if (counts) cnt += fcnt[row + i - 1];
        }
        // Block j-1 ends exactly at i.
        const s = i - len;
        if (s >= 0 && emptyPref[i] - emptyPref[s] === 0) {
          if (s === 0) {
            if (j === 1) {
              ok = 1;
              if (counts) cnt += 1;
            }
          } else if (line[s - 1] !== FILLED && pref[prev + s - 1] === 1) {
            ok = 1;
            if (counts) cnt += fcnt[prev + s - 1];
          }
        }
        pref[row + i] = ok;
        if (counts) fcnt[row + i] = cnt > COUNT_CAP ? COUNT_CAP : cnt;
      }
    }

    // suff[k][i]: no blocks left, so no filled cell in [i, L).
    for (let i = 0; i <= L; i++) {
      const v = filledPref[L] - filledPref[i] === 0 ? 1 : 0;
      suff[k * W2 + i] = v;
      if (counts) bcnt[k * W2 + i] = v;
    }
    for (let j = k - 1; j >= 0; j--) {
      const len = clue[j];
      const row = j * W2;
      const next = (j + 1) * W2;
      for (let i = L; i >= 0; i--) {
        let ok = 0;
        let cnt = 0;
        // Cell i is a gap: blocks j.. fit in [i+1, L).
        if (i < L && line[i] !== FILLED && suff[row + i + 1] === 1) {
          ok = 1;
          if (counts) cnt += bcnt[row + i + 1];
        }
        // Block j starts exactly at i.
        const e = i + len;
        if (e <= L && emptyPref[e] - emptyPref[i] === 0) {
          if (e === L) {
            if (j === k - 1) {
              ok = 1;
              if (counts) cnt += 1;
            }
          } else if (line[e] !== FILLED && suff[next + e + 1] === 1) {
            ok = 1;
            if (counts) cnt += bcnt[next + e + 1];
          }
        }
        suff[row + i] = ok;
        if (counts) bcnt[row + i] = cnt > COUNT_CAP ? COUNT_CAP : cnt;
      }
    }

    const a = this.analysis;
    a.L = L;
    a.k = k;
    a.clue = clue;
    a.line = line;
    a.total = counts ? fcnt[k * W1 + L] : -1;
    return a;
  }

  /** Whether block j may start at s (its cells free, separators not filled,
   *  the blocks before and after it placeable). */
  private blockFits(a: LineAnalysis, j: number, s: number): boolean {
    const { L, k, clue, line, pref, suff } = a;
    const W1 = L + 1;
    const W2 = L + 2;
    const len = clue[j];
    const e = s + len;
    if (e > L) return false;
    for (let c = s; c < e; c++) if (line[c] === EMPTY) return false;
    if (s > 0) {
      if (line[s - 1] === FILLED) return false;
      if (pref[j * W1 + s - 1] !== 1) return false;
    } else if (j !== 0) {
      return false;
    }
    if (e < L) {
      if (line[e] === FILLED) return false;
      if (suff[(j + 1) * W2 + e + 1] !== 1) return false;
    } else if (j !== k - 1) {
      return false;
    }
    return true;
  }

  /**
   * The cells the clue forces, written into `out` (same length as the line):
   * cells already known keep their value, forced cells get FILLED/EMPTY,
   * the rest stay UNKNOWN. Returns false when no placement fits at all.
   */
  forced(a: LineAnalysis, out: Int8Array): boolean {
    const { L, k, clue, line, pref, suff } = a;
    const W1 = L + 1;
    const W2 = L + 2;
    if (pref[k * W1 + L] !== 1) return false;
    const canEmpty = new Uint8Array(L);
    for (let c = 0; c < L; c++) {
      if (line[c] === FILLED) continue;
      for (let j = 0; j <= k; j++) {
        if (pref[j * W1 + c] === 1 && suff[j * W2 + c + 1] === 1) {
          canEmpty[c] = 1;
          break;
        }
      }
    }
    const fillMark = new Int32Array(L + 1);
    for (let j = 0; j < k; j++) {
      const len = clue[j];
      for (let s = 0; s + len <= L; s++) {
        if (this.blockFits(a, j, s)) {
          fillMark[s]++;
          fillMark[s + len]--;
        }
      }
    }
    let run = 0;
    for (let c = 0; c < L; c++) {
      run += fillMark[c];
      if (line[c] !== UNKNOWN) {
        out[c] = line[c];
        continue;
      }
      const canFill = run > 0;
      const canBeEmpty = canEmpty[c] === 1;
      if (!canFill && !canBeEmpty) return false;
      out[c] = canFill && canBeEmpty ? UNKNOWN : canFill ? FILLED : EMPTY;
    }
    return true;
  }

  /** Every placement of the blocks (arrays of block start positions), or null
   *  when there are more than `cap` of them. A placement is feasible only
   *  against the line's known cells. */
  enumerate(a: LineAnalysis, cap: number): number[][] | null {
    const { L, k, clue } = a;
    if (a.total === 0) return [];
    if (a.total > cap) return null;
    const out: number[][] = [];
    const starts = new Int32Array(k);
    // Filled cells between the previous block's end and this block's start
    // would be covered by no block, so they forbid the start.
    const filledPref = new Int32Array(L + 1);
    for (let i = 0; i < L; i++) filledPref[i + 1] = filledPref[i] + (a.line[i] === FILLED ? 1 : 0);
    // Minimum cells the blocks from j on need, separators included.
    const need = new Int32Array(k + 1);
    for (let j = k - 1; j >= 0; j--) need[j] = need[j + 1] + clue[j] + (j + 1 < k ? 1 : 0);
    const rec = (j: number, minStart: number): boolean => {
      if (out.length > cap) return false;
      if (j === k) {
        // No filled cell may remain uncovered past the last block.
        if (filledPref[L] - filledPref[minStart] > 0) return true;
        out.push(Array.from(starts));
        return true;
      }
      const len = clue[j];
      const room = L - need[j + 1] - (j + 1 < k ? 1 : 0);
      for (let s = minStart; s + len <= room; s++) {
        if (filledPref[s] - filledPref[minStart] > 0) continue;
        if (!this.blockFits(a, j, s)) continue;
        starts[j] = s;
        if (!rec(j + 1, s + len + 1)) return false;
      }
      return true;
    };
    if (!rec(0, 0)) return null;
    return out;
  }

  /** For each cell, the fraction of placements (capped counts) that fill it. */
  fillFractions(a: LineAnalysis, out: Float64Array): void {
    const { L, k, clue, line, fcnt, bcnt } = a;
    const W1 = L + 1;
    const W2 = L + 2;
    const total = a.total;
    out.fill(0);
    if (total === 0) return;
    for (let j = 0; j < k; j++) {
      const len = clue[j];
      for (let s = 0; s + len <= L; s++) {
        let before = 0;
        if (s === 0) {
          if (j === 0) before = 1;
        } else if (line[s - 1] !== FILLED) {
          before = fcnt[j * W1 + s - 1];
        }
        if (before === 0) continue;
        const e = s + len;
        let after = 0;
        if (e === L) {
          if (j === k - 1) after = 1;
        } else if (line[e] !== FILLED) {
          after = bcnt[(j + 1) * W2 + e + 1];
        }
        if (after === 0) continue;
        let blockFree = true;
        for (let c = s; c < e; c++) if (line[c] === EMPTY) { blockFree = false; break; }
        if (!blockFree) continue;
        const ways = before * after;
        if (ways === 0) continue;
        for (let c = s; c < e; c++) out[c] += ways;
      }
    }
    for (let c = 0; c < L; c++) out[c] = Math.min(1, out[c] / total);
  }
}
