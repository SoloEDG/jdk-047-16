import type { Evolution, Grid, Rule } from '../../../shared/types';
import { makeLattice } from '../../../shared/grid';
/**
 * 计数上限随格制变化：方格八邻居用 0..8，六角格六邻居用 0..6。
 * 超出的规则值不会在本代生效，由规则确认界面在转格前提示。
 */
export function evolve(grid: Grid, size: number, rule: Rule, latticeKind: 'square' | 'hex' = 'square'): Evolution {
  const lattice = makeLattice(latticeKind, size);
  const next = Array<number>(grid.length).fill(0);
  const events: Evolution['events'] = [];
  for (let index = 0; index < lattice.count; index++) {
    const cell = lattice.cell(index);
    const count = lattice.neighbors(cell.x, cell.y, rule.boundary).reduce((sum, neighbor) => sum + grid[neighbor], 0);
    const alive = grid[index] === 1;
    next[index] = (alive ? rule.survive : rule.birth).includes(count) ? 1 : 0;
    if (next[index] !== grid[index]) events.push({ index, x: cell.x, y: cell.y, kind: next[index] ? 'birth' : 'death' });
  }
  return { grid: next, events };
}
