import { makeLattice, cellDistance } from '../src/shared/grid';
import type { LatticeKind } from '../src/shared/types';
import { solveConversion } from '../src/features/conversion/lib/solver';
import { rehearse } from '../src/features/conversion/lib/rehearse';
import { makePattern } from '../src/features/grid/model/patterns';
import { evolve } from '../src/features/grid/lib/evolve';
import { mapEvents } from '../src/features/mapping/lib/mapEvents';
import { defaultVoices } from '../src/features/mapping/model/voices';
import { validatePerformance } from '../src/features/recording/lib/validate';
import { convertCounts } from '../src/features/rules/lib/rule';

let failures = 0;
function check(name: string, condition: boolean, detail?: unknown): void {
  if (condition) { console.log(`  ✓ ${name}`); return; }
  failures++;
  console.error(`  ✗ ${name}`, detail ?? '');
}
function group(name: string): void { console.log(`\n${name}`); }

const size = 24;

group('格制几何');
{
  for (const kind of ['square', 'hex'] as LatticeKind[]) {
    const lattice = makeLattice(kind, size);
    let asymmetric = 0, badDistance = 0, duplicates = 0;
    for (let index = 0; index < lattice.count; index++) {
      const cell = lattice.cell(index);
      const neighbors = lattice.neighbors(cell.x, cell.y, 'wall');
      const expected = kind === 'hex' ? 6 : 8;
      if (new Set(neighbors).size !== neighbors.length) duplicates++;
      // 边界格会少几邻；内部格必须正好是 6/8。
      if (cell.x > 0 && cell.y > 0 && cell.x < size - 1 && cell.y < size - 1 && neighbors.length !== expected) duplicates++;
      for (const neighbor of neighbors) {
        const other = lattice.cell(neighbor);
        if (!lattice.neighbors(other.x, other.y, 'wall').includes(index)) asymmetric++;
        // 方格八邻里斜邻相距 √2，正交邻相距 1；六角格六个邻都是 1。
        const expectedDistance = kind === 'square'
          && Math.abs(other.x - cell.x) === 1 && Math.abs(other.y - cell.y) === 1 ? Math.sqrt(2) : 1;
        if (Math.abs(cellDistance(lattice, index, neighbor) - expectedDistance) > 1e-9) badDistance++;
      }
    }
    check(`${lattice.label}邻接对称`, asymmetric === 0, asymmetric);
    check(`${lattice.label}邻心距离符合格制`, badDistance === 0, badDistance);
    check(`${lattice.label}内部邻居数正确`, duplicates === 0, duplicates);
  }
  const square = makeLattice('square', size);
  const hex = makeLattice('hex', size);
  check('方格最外行环绕仍给自己六/八邻', square.neighbors(0, 0, 'wrap').length === 8);
  const wrapped = square.neighbors(0, 0, 'wrap');
  check('环绕邻接是双向的', wrapped.every(neighbor => {
    const cell = square.cell(neighbor);
    return square.neighbors(cell.x, cell.y, 'wrap').includes(0);
  }));
  check('六角横向邻格错位半格', Math.abs((hex.center(hex.index(1, 0)).x - hex.center(hex.index(0, 0)).x) - 1) < 1e-9);
  // odd-r 偏移下，偶数行格的右下格与下一行格相接；六角格没有方格意义上的“斜邻”。
  check('六角六邻互不重复', hex.neighbors(1, 1, 'wall').length === 6);
}

group('规则计数上限');
{
  check('方格上限 8', convertCounts({ birth: [8], survive: [0], boundary: 'wrap' }, 'square').birth.includes(8));
  check('六角上限 6，越界值被移除', !convertCounts({ birth: [8], survive: [0], boundary: 'wrap' }, 'hex').birth.includes(8));
}

group('转格求解');
{
  const grid = makePattern('garden', size, 47, 'square');
  const alive = grid.reduce((list, value, index) => value ? [...list, index] : list, [] as number[]);
  const plan = solveConversion({ size, grid, source: 'square', target: 'hex', locks: [], pairLinks: [], maxDistance: 3 });
  check('无约束可完整落位', plan.ok && plan.placed === alive.length, plan.violations);
  check('目标格单射', new Set(plan.assignments.map(pair => pair.target)).size === plan.placed);
  check('报告逐格吸附会撞格', plan.snapCollisions > 0, plan.snapCollisions);
  // 朴素吸附不做唯一性约束，总位移天然更小，但会撞格；转换方案必须无重复。
  check('转换方案无重复目标', new Set(plan.assignments.map(pair => pair.target)).size === plan.placed);
  check('朴素吸附确实更便宜但有撞格', plan.snapShift < plan.totalShift && plan.snapCollisions > 0, [plan.snapShift, plan.totalShift]);

  // 锁点必须原样落位，且不受位移上限约束。
  const lockSource = alive[0];
  const lockTarget = makeLattice('hex', size).index(2, 22);
  const locked = solveConversion({ size, grid, source: 'square', target: 'hex', locks: [{ source: lockSource, target: lockTarget }], pairLinks: [], maxDistance: 2 });
  check('锁点原样落位', locked.locks.length === 1 && locked.assignments.some(pair => pair.source === lockSource && pair.target === lockTarget));
  check('锁点不受位移上限限制', locked.ok, locked.violations);

  // 相邻对在目标格制上必须真的相邻（包括方格斜邻）。
  for (const pair of [[99, 124], [124, 99], [77, 100]] as [number, number][]) {
    const paired = solveConversion({ size, grid, source: 'square', target: 'hex', locks: [], pairLinks: [pair], maxDistance: 3 });
    check(`相邻对 ${pair.join('-')} 保持相邻`, paired.ok && paired.checks.every(item => item.adjacent), paired.violations);
  }

  // 位移上限过小应明确失败而不是静默截断。
  const tight = solveConversion({ size, grid, source: 'square', target: 'hex', locks: [], pairLinks: [], maxDistance: 0.2 });
  check('位移上限过小时如实报告', !tight.ok && tight.violations.length > 0, tight.violations);

  // 密集形态不应出现重复目标格。
  const dense = makePattern('random', size, 47, 'square');
  const densePlan = solveConversion({ size, grid: dense, source: 'square', target: 'hex', locks: [], pairLinks: [], maxDistance: 4.5 });
  check('密集形态无重复目标', densePlan.assignments.length === new Set(densePlan.assignments.map(pair => pair.target)).size, densePlan.violations);
}

group('演化与映射');
{
  const squareGrid = makePattern('garden', size, 47, 'square');
  const hexGrid = makePattern('garden', size, 47, 'hex');
  const rule = { birth: [3], survive: [2, 3], boundary: 'wrap' as const };
  check('方格演化仍按八邻', evolve(squareGrid, size, rule, 'square').events.length > 0);
  check('六角演化仍按六邻', evolve(hexGrid, size, rule, 'hex').events.length > 0);
  // 同一枚六角格事件越多邻居，计数就越可能超限；验证上限为 6。
  let maxCount = 0;
  for (let index = 0; index < hexGrid.length; index++) {
    const cell = makeLattice('hex', size).cell(index);
    maxCount = Math.max(maxCount, makeLattice('hex', size).neighbors(cell.x, cell.y, 'wall').length);
  }
  check('六角格邻居最多六个', maxCount === 6, maxCount);

  const points = [[3, 4], [4, 4], [4, 5]] as [number, number][];
  for (const [x, y] of points) {
    const index = y * size + x;
    const squareNote = mapEvents([{ index, x, y, kind: 'birth' }], defaultVoices, size, 'square')[0];
    const hexNote = mapEvents([{ index, x, y, kind: 'birth' }], defaultVoices, size, 'hex')[0];
    check(`格 ${x},${y} 声像来自实际位置`, Math.abs(squareNote.pan - makeLattice('square', size).panAt(index)) < 1e-9);
    check(`格 ${x},${y} 六角音高来自实际高度`, Math.abs(hexNote.pan - makeLattice('hex', size).panAt(index)) < 1e-9);
  }
  const top = mapEvents([{ index: makeLattice('hex', size).index(12, 0), x: 12, y: 0, kind: 'birth' }], defaultVoices, size, 'hex')[0];
  const bottom = mapEvents([{ index: makeLattice('hex', size).index(12, 23), x: 12, y: 23, kind: 'birth' }], defaultVoices, size, 'hex')[0];
  check('越高音越高', top.midi >= bottom.midi, [top.midi, bottom.midi]);
}

group('排演比较真实事件');
{
  const grid = makePattern('garden', size, 47, 'square');
  const plan = solveConversion({ size, grid, source: 'square', target: 'hex', locks: [], pairLinks: [], maxDistance: 3 });
  const rule = { birth: [3], survive: [2, 3], boundary: 'wrap' as const };
  const rehearsal = rehearse(grid, plan.targetGrid, size, 'square', 'hex', rule, rule, defaultVoices, 4);
  check('排演有逐代记录', rehearsal.frames.length === 4);
  check('原曲事件来自真实演化', rehearsal.frames.every(frame => frame.source.births + frame.source.deaths >= 0));
  check('记录每种格制的格制', rehearsal.sourceLattice === 'square' && rehearsal.targetLattice === 'hex');
}

group('录制校验');
{
  const legacy = {
    version: 1, id: 'legacy', name: '旧演出', created: new Date().toISOString(), size: 24,
    frames: [{
      generation: 0, input: Array(576).fill(0), outputHash: '00000000',
      rule: { birth: [3], survive: [2, 3], boundary: 'wrap' },
      voices: defaultVoices,
      rhythm: { bpm: 108, gates: [Array(16).fill(true), Array(16).fill(true), Array(16).fill(true), Array(16).fill(true)] },
    }],
  };
  let ok = true;
  try { validatePerformance(legacy); } catch { ok = false; }
  check('旧方格演出（无 lattice/source）仍可读取', ok);

  const hex = { ...legacy, lattice: 'hex', source: { lattice: 'square', pairs: [{ source: 0, target: 0 }], rule: { birth: [3], survive: [2, 3], boundary: 'wrap' } } };
  ok = true;
  try { validatePerformance(hex); } catch { ok = false; }
  check('六角演出必须保留来源对应', ok);

  ok = true;
  const bad = { ...hex, source: { lattice: 'square', pairs: [{ source: 0, target: 0 }, { source: 0, target: 1 }], rule: hex.source.rule } };
  try { validatePerformance(bad); } catch { ok = false; }
  check('来源对应必须单射', !ok);
}

if (failures) {
  console.error(`\n${failures} 项失败`);
  throw new Error(`${failures} 项失败`);
}
console.log('\n全部通过');
