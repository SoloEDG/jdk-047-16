import { paintPath, tracePath, makeLattice } from '../../../shared/grid';
import type { Grid, LatticeKind } from '../../../shared/types';

/** 保留旧调用形状，额外接受格制；六角格上的拖动会落在真实邻格上。 */
export function paintLine(grid: Grid, size: number, from: number, to: number, value: number, kind: LatticeKind = 'square'): Grid {
  return paintPath(grid, makeLattice(kind, size), from, to, value);
}

export { tracePath };
