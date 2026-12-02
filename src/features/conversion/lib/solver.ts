import type { ConversionPair, Grid, LatticeKind } from '../../../shared/types';
import { cellDistance, makeLattice } from '../../../shared/grid';

export interface PairCheck {
  pair: [number, number];
  adjacent: boolean;
  distance: number;
}

export interface ConversionPlan {
  ok: boolean;
  source: LatticeKind;
  target: LatticeKind;
  size: number;
  alive: number;
  placed: number;
  assignments: ConversionPair[];
  targetGrid: Grid;
  locks: ConversionPair[];
  checks: PairCheck[];
  /** 总屏幕位移，单位：格。 */
  totalShift: number;
  averageShift: number;
  /** 逐格吸附的最小总位移，仅作对照。 */
  snapShift: number;
  /** 逐格吸附会撞上的重复目标数。 */
  snapCollisions: number;
  violations: string[];
}

export interface ConversionRequest {
  size: number;
  grid: Grid;
  source: LatticeKind;
  target: LatticeKind;
  locks: ConversionPair[];
  pairLinks: [number, number][];
  /** 屏幕距离上限，单位：格。锁点不受此限。 */
  maxDistance: number;
}

function dedupeLinks(links: [number, number][]): [number, number][] {
  const seen = new Set<string>();
  const result: [number, number][] = [];
  for (const [a, b] of links) {
    if (a === b) continue;
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push([a, b]);
  }
  return result;
}

/**
 * 把方格乐句转到另一种格制：
 * 1. 锁点原样落位；
 * 2. 必须相邻的活格对作为连通块一起求解，块内每对都必须落在目标格制的真实邻格；
 * 3. 其余活格按屏幕距离贪心 + 交换/迁移优化；
 * 4. 所有目标格唯一，任何非锁格不超过位移上限。
 */
export function solveConversion(request: ConversionRequest): ConversionPlan {
  const { size, grid, source, target, maxDistance } = request;
  const sourceLattice = makeLattice(source, size);
  const targetLattice = makeLattice(target, size);
  const violations: string[] = [];
  const alive = grid.reduce((list, value, index) => value ? [...list, index] : list, [] as number[]);
  const aliveSet = new Set(alive);

  const assignments = new Map<number, number>();
  const used = new Set<number>();
  const lockSources = new Set<number>();
  const locks: ConversionPair[] = [];
  for (const lock of request.locks) {
    if (!aliveSet.has(lock.source)) { violations.push(`锁点 #${lock.source} 不是活格`); continue; }
    if (!targetLattice.inside(lock.target % size, Math.floor(lock.target / size))) { violations.push(`锁点 #${lock.source} 的目标超出格面`); continue; }
    if (assignments.has(lock.source)) { violations.push(`锁点 #${lock.source} 重复`); continue; }
    if (used.has(lock.target)) { violations.push(`目标格 ${lock.target} 被多个锁点占用`); continue; }
    assignments.set(lock.source, lock.target);
    used.add(lock.target);
    lockSources.add(lock.source);
    locks.push(lock);
  }

  const links = dedupeLinks(request.pairLinks).filter(([a, b]) => {
    if (!aliveSet.has(a) || !aliveSet.has(b)) { violations.push(`相邻对 (#${a}, #${b}) 含非活格`); return false; }
    return true;
  });

  const graph = new Map<number, number[]>();
  for (const index of alive) graph.set(index, []);
  for (const [a, b] of links) { graph.get(a)!.push(b); graph.get(b)!.push(a); }

  // 相邻对连成的块；其余是单格。单格块之间不共享目标格。
  const visited = new Set<number>();
  const blocks: number[][] = [];
  for (const index of alive) {
    if (visited.has(index)) continue;
    visited.add(index);
    const stack = [index];
    const block: number[] = [];
    while (stack.length) {
      const node = stack.pop()!;
      block.push(node);
      for (const next of graph.get(node)!) {
        if (!visited.has(next)) { visited.add(next); stack.push(next); }
      }
    }
    blocks.push(block);
  }
  blocks.sort((a, b) => Number(b.some(n => lockSources.has(n))) - Number(a.some(n => lockSources.has(n))) || b.length - a.length);

  const adjacentInTarget = (a: number, b: number): boolean => {
    const cell = targetLattice.cell(a);
    return targetLattice.neighbors(cell.x, cell.y, 'wall').includes(b);
  };
  // 位移是屏幕上同一枚细胞从原格心走到目标格心的距离。
  // 两种格制都以“相邻格心距离 = 1”为单位铺在同一块舞台上，无需再换算。
  const shift = (a: number, b: number): number => {
    const p = sourceLattice.center(a);
    const q = targetLattice.center(b);
    return Math.hypot(p.x - q.x, p.y - q.y);
  };

  const within = (a: number, b: number): boolean => lockSources.has(a) || shift(a, b) <= maxDistance + 1e-9;

  /** 按块搜索：块内每对相邻对都要在目标格制上真的相邻，并选总位移最小。 */
  function placeBlock(block: number[]): boolean {
    // 已锁的格参与约束，但位置不动；其余格从未锁的起点展开。
    const free = block.filter(node => !assignments.has(node));
    if (free.length === 0) {
      for (const [a, b] of links) {
        if (!block.includes(a) || !block.includes(b)) continue;
        if (!adjacentInTarget(assignments.get(a)!, assignments.get(b)!)) {
          violations.push(`锁点对 (#${a}, #${b}) 在${targetLattice.label}上并不相邻`);
          return false;
        }
      }
      return true;
    }
    // 从已锁格或块内第一个格出发，逐层展开，保证相邻限制沿树传递。
    const order: number[] = [];
    const seen = new Set<number>();
    const seeds = block.filter(node => assignments.has(node));
    const queue = seeds.length ? [...seeds] : [block[0]];
    for (const seed of queue) seen.add(seed);
    while (queue.length) {
      const node = queue.shift()!;
      order.push(node);
      for (const next of graph.get(node)!) {
        if (block.includes(next) && !seen.has(next)) { seen.add(next); queue.push(next); }
      }
    }

    let bestCost = Infinity;
    let best: Map<number, number> | null = null;
    const local = new Map<number, number>();
    const localUsed = new Set<number>();
    for (const node of block) if (assignments.has(node)) localUsed.add(assignments.get(node)!);

    function candidates(node: number): number[] {
      const fixed = graph.get(node)!.filter(other => local.has(other) || assignments.has(other)).map(other => local.get(other) ?? assignments.get(other)!);
      const list: number[] = [];
      for (let index = 0; index < targetLattice.count; index++) {
        if (localUsed.has(index) || used.has(index)) continue;
        if (!within(node, index)) continue;
        if (fixed.some(anchor => !adjacentInTarget(index, anchor))) continue;
        list.push(index);
      }
      list.sort((a, b) => shift(node, a) - shift(node, b));
      // 每格只保留最近的候选；六角格密度相近，36 个足够覆盖可行的相邻位。
      return list.slice(0, 36);
    }

    function search(position: number, cost: number): void {
      if (cost >= bestCost) return;
      if (position >= order.length) { bestCost = cost; best = new Map(local); return; }
      const node = order[position];
      if (assignments.has(node)) { search(position + 1, cost); return; }
      for (const index of candidates(node)) {
        local.set(node, index);
        localUsed.add(index);
        search(position + 1, cost + shift(node, index));
        localUsed.delete(index);
        local.delete(node);
      }
    }
    search(0, 0);
    if (!best) {
      violations.push(`相邻对块 ${block.map(node => `#${node}`).join(' / ')} 在位移上限 ${maxDistance.toFixed(1)} 格内无法保持${targetLattice.neighborLabel}相邻`);
      return false;
    }
    for (const [node, index] of best as Map<number, number>) {
      assignments.set(node, index);
      used.add(index);
    }
    return true;
  }

  for (const block of blocks) if (block.length > 1) placeBlock(block);

  const singles = blocks.filter(block => block.length === 1 && !assignments.has(block[0])).map(block => block[0]);

  // 单格匹配用增广路径求解（Kuhn），而不是按最近候选贪心：
  // 贪心在密集形态下会先占掉对方的最近格，最后几格无位可落；增广能把这些僵局换开。
  const MAX_SINGLE_CANDIDATES = Math.max(24, Math.min(96, Math.ceil(singles.length * 3)));
  const candidateLists = new Map<number, number[]>();
  for (const node of singles) {
    const list = Array.from({ length: targetLattice.count }, (_, index) => index)
      .filter(index => !used.has(index) && shift(node, index) <= maxDistance + 1e-9);
    list.sort((a, b) => shift(node, a) - shift(node, b));
    candidateLists.set(node, list.slice(0, MAX_SINGLE_CANDIDATES));
  }
  const matchOfSource = new Map<number, number>();
  const matchOfTarget = new Map<number, number>();
  const extendedList = new Map<number, number[]>();
  function neighbors(node: number): number[] {
    return extendedList.get(node) ?? candidateLists.get(node)!;
  }
  // 标准 Kuhn 增广：找到空位或把原占用者挪到别处，再占它的位。
  // 关键不变量：matchOfTarget 只保存“当前还持有该格”的来源，被挪走的来源会删除旧登记。
  function augment(node: number, visited: Set<number>): boolean {
    for (const target of neighbors(node)) {
      if (visited.has(target)) continue;
      visited.add(target);
      const occupier = matchOfTarget.get(target);
      if (occupier === undefined || augment(occupier, visited)) {
        matchOfSource.set(node, target);
        matchOfTarget.set(target, node);
        return true;
      }
    }
    return false;
  }
  for (const node of singles) augment(node, new Set());

  // 二分图不够时，允许远离原格更远的候选再来一轮，再由距上限过滤。
  const unmatched = singles.filter(node => !matchOfSource.has(node));
  if (unmatched.length) {
    for (const node of unmatched) {
      const wider = Array.from({ length: targetLattice.count }, (_, index) => index)
        .filter(index => !used.has(index) && shift(node, index) <= maxDistance + 1e-9)
        .sort((a, b) => shift(node, a) - shift(node, b));
      extendedList.set(node, wider.slice(0, 240));
    }
    for (const node of unmatched) augment(node, new Set());
  }
  // matchOfTarget 是权威记录：每个目标格最多只有一个来源，且该来源已放弃旧目标。
  for (const [target, node] of matchOfTarget) {
    assignments.set(node, target);
  }
  // 以最终 assignments 为准重建占用表，避免前面各阶段留下的 used 与实际落点不一致。
  used.clear();
  for (const target of assignments.values()) used.add(target);
  for (const node of singles) {
    if (!matchOfSource.has(node)) violations.push(`格 #${node} 在位移上限内没有可用目标格`);
  }

  // 单格局部优化：交换两格的目标，或迁进真正空闲的格。
  // 不变量：occupied 始终恰好等于 assignments 的目标集合，任何一步都从它派生。
  const singleSet = new Set(singles.filter(node => assignments.has(node)));
  function rebuildOccupied(): void {
    used.clear();
    for (const target of assignments.values()) used.add(target);
  }
  rebuildOccupied();
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    const list = [...singleSet];
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (assignments.get(a) === undefined) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        // 每轮重读两格当前目标；前面的交换可能已经改过其中一格。
        const ta = assignments.get(a);
        const tb = assignments.get(b);
        if (ta === undefined || tb === undefined) continue;
        if (shift(a, tb) <= maxDistance + 1e-9 && shift(b, ta) <= maxDistance + 1e-9
          && shift(a, tb) + shift(b, ta) < shift(a, ta) + shift(b, tb) - 1e-9) {
          // 纯交换：目标集合不变，occupied 无需改动。
          assignments.set(a, tb);
          assignments.set(b, ta);
          changed = true;
        }
      }
      const currentTarget = assignments.get(a);
      if (currentTarget === undefined) continue;
      for (let index = 0; index < targetLattice.count; index++) {
        if (used.has(index)) continue;
        if (shift(a, index) > maxDistance + 1e-9) continue;
        if (shift(a, index) < shift(a, currentTarget) - 1e-9) {
          assignments.set(a, index);
          rebuildOccupied();
          changed = true;
          break;
        }
      }
    }
    rebuildOccupied();
    if (!changed) break;
  }

  // 朴素做法：每枚细胞各自吸附到最近的格心，完全不看别的细胞占没占。
  // 这里不做去重，只统计它会撞出多少个重复目标，作为“会撞格”的对照。
  let snapShift = 0;
  const snapTargets: number[] = [];
  for (const index of alive) {
    let best = 0;
    let bestDistance = Infinity;
    for (let candidate = 0; candidate < targetLattice.count; candidate++) {
      const distance = shift(index, candidate);
      if (distance < bestDistance) { best = candidate; bestDistance = distance; }
    }
    snapTargets.push(best);
    snapShift += bestDistance;
  }
  const snapCollisions = snapTargets.length - new Set(snapTargets).size;

  // 最终校验：唯一目标、锁点原样、必须相邻的对仍相邻、位移不超限。
  for (const lock of locks) if (assignments.get(lock.source) !== lock.target) violations.push(`锁点 #${lock.source} 未落在指定目标`);
  if (new Set(assignments.values()).size !== assignments.size) violations.push('目标格出现重复占用');
  for (const [a, b] of links) {
    const ta = assignments.get(a);
    const tb = assignments.get(b);
    if (ta === undefined || tb === undefined) { violations.push(`相邻对 (#${a}, #${b}) 未能落位`); continue; }
    if (!adjacentInTarget(ta, tb)) violations.push(`相邻对 (#${a}, #${b}) 在${targetLattice.label}上并不相邻`);
  }
  for (const [index, targetIndex] of assignments) {
    if (!within(index, targetIndex)) violations.push(`格 #${index} 超出位移上限 ${maxDistance.toFixed(1)} 格`);
  }

  const checks: PairCheck[] = links.map(([a, b]) => {
    const ta = assignments.get(a);
    const tb = assignments.get(b);
    return {
      pair: [a, b],
      adjacent: ta !== undefined && tb !== undefined && adjacentInTarget(ta, tb),
      distance: ta !== undefined && tb !== undefined ? cellDistance(targetLattice, ta, tb) : Infinity,
    };
  });

  const targetGrid = Array<number>(targetLattice.count).fill(0);
  for (const index of assignments.values()) targetGrid[index] = 1;
  let totalShift = 0;
  for (const [index, targetIndex] of assignments) totalShift += shift(index, targetIndex);

  const placed = assignments.size;
  return {
    ok: placed === alive.length && violations.length === 0 && checks.every(check => check.adjacent),
    source, target, size,
    alive: alive.length, placed,
    assignments: [...assignments].map(([sourceIndex, targetIndex]) => ({ source: sourceIndex, target: targetIndex })),
    targetGrid, locks, checks,
    totalShift, averageShift: placed ? totalShift / placed : 0,
    snapShift, snapCollisions,
    violations: [...new Set(violations)],
  };
}

/** 恒等映射：旧方格演出逐格追到原格，也用于把当前网格转成来源对应表。 */
export function identityPairs(grid: Grid): ConversionPair[] {
  return grid.reduce((pairs, value, index) => value ? [...pairs, { source: index, target: index }] : pairs, [] as ConversionPair[]);
}

export function pairMap(pairs: ConversionPair[]): Map<number, number> {
  return new Map(pairs.map(pair => [pair.source, pair.target]));
}

export function inversePairs(pairs: ConversionPair[]): ConversionPair[] {
  return pairs.map(pair => ({ source: pair.target, target: pair.source }));
}

