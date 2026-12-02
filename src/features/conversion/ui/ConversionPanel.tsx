import { useMemo, useState } from 'react';
import type { ConversionPair, LatticeKind, Rule, Voice } from '../../../shared/types';
import { makeLattice } from '../../../shared/grid';
import { countCeiling, outOfRangeCounts, ruleLabel } from '../../rules';
import { solveConversion } from '../lib/solver';
import type { ConversionPlan } from '../lib/solver';
import { noteSummaryLine, rehearse, rehearseFinalGrids } from '../lib/rehearse';
import { ConversionSummary } from './ConversionSummary';
import { GridCanvas } from '../../grid/ui/GridCanvas';

export interface ConversionSelection {
  locks: ConversionPair[];
  pairStart: number | null;
  pairs: [number, number][];
}

export interface ConversionPayload {
  plan: ConversionPlan;
  targetLattice: LatticeKind;
  rule: Rule;
  pairs: ConversionPair[];
  rehearsal: ReturnType<typeof rehearse>;
}

interface Props {
  size: number;
  /** 当前工作区格制；转换从它出发，目标总是另一种。 */
  lattice: LatticeKind;
  grid: number[];
  rule: Rule;
  voices: Voice[];
  selection: ConversionSelection;
  onSelection: (selection: ConversionSelection) => void;
  onCancel: () => void;
  onApply: (payload: ConversionPayload) => void;
}

const MAX_PAIR = 12;
const GENERATIONS = 8;

/**
 * 转格工作台：在原方格上落锁点、圈相邻对，求解后确认规则并排演，
 * 只有 onApply 才提交，取消时工作区完全不变。
 */
export function ConversionPanel({ size, lattice, grid, rule, voices, selection, onSelection, onCancel, onApply }: Props) {
  const sourceLattice = lattice;
  const [targetLattice, setTargetLattice] = useState<LatticeKind>(lattice === 'hex' ? 'square' : 'hex');
  const [maxDistance, setMaxDistance] = useState(3);
  const [draftRule, setDraftRule] = useState<Rule | null>(null);
  const [rehearsal, setRehearsal] = useState<ReturnType<typeof rehearse> | null>(null);

  const plan = useMemo(() => solveConversion({
    size, grid, source: sourceLattice, target: targetLattice,
    locks: selection.locks, pairLinks: selection.pairs, maxDistance,
  }), [size, grid, targetLattice, selection.locks, selection.pairs, maxDistance]);

  const candidateRule = draftRule ?? rule;
  const outOfRange = outOfRangeCounts(candidateRule, targetLattice);
  const ruleReady = outOfRange.length === 0;
  const pairsValid = selection.pairs.every(([a, b]) => grid[a] === 1 && grid[b] === 1 && !selection.locks.some(lock => lock.source === a || lock.source === b));
  // 跨边邻居在规则里相邻，屏幕上却隔着一条边；单独列出，避免“看不见却相邻”的误会。
  // 方格斜邻在六角格上没有对应边：这类相邻对是“必须保持相邻”的硬约束，预演里会直接标红。
  const diagonalPairs = useMemo(() => {
    if (sourceLattice !== 'square') return [] as [number, number][];
    const lattice = makeLattice('square', size);
    return selection.pairs.filter(([a, b]) => {
      const ca = lattice.cell(a);
      const cb = lattice.cell(b);
      return Math.abs(ca.x - cb.x) === 1 && Math.abs(ca.y - cb.y) === 1;
    });
  }, [selection.pairs, sourceLattice, size]);
  const wrapping = useMemo(() => {
    const lattice = makeLattice(sourceLattice, size);
    const result: [number, number][] = [];
    for (const [a, b] of selection.pairs) {
      const cell = lattice.cell(a);
      const inside = lattice.neighbors(cell.x, cell.y, 'wall').includes(b);
      // 规则是环绕时，这两格在演化中相邻，只是显示不在身侧。
      if (!inside && rule.boundary === 'wrap') result.push([a, b]);
    }
    return result;
  }, [selection.pairs, sourceLattice, size, rule.boundary]);
  const canApply = plan.ok && ruleReady && rehearsal !== null;

  function reset(): void {
    onSelection({ locks: [], pairStart: null, pairs: [] });
    setRehearsal(null); setDraftRule(null);
  }
  function swapTarget(): void {
    setTargetLattice(value => value === 'hex' ? 'square' : 'hex');
    reset();
  }
  function cycleLock(index: number): void {
    if (grid[index] !== 1) return;
    const existing = selection.locks.find(lock => lock.source === index);
    if (existing) {
      onSelection({ ...selection, locks: selection.locks.filter(lock => lock.source !== index) });
      return;
    }
    const target = nearestFreeTarget(index, selection.locks, sourceLattice, targetLattice, size);
    onSelection({ ...selection, locks: [...selection.locks, { source: index, target }] });
  }
  function cyclePair(index: number): void {
    if (grid[index] !== 1) return;
    if (selection.pairStart === null) { onSelection({ ...selection, pairStart: index }); return; }
    if (selection.pairStart === index) { onSelection({ ...selection, pairStart: null }); return; }
    const pair: [number, number] = [selection.pairStart, index];
    const exists = selection.pairs.some(([a, b]) => (a === pair[0] && b === pair[1]) || (a === pair[1] && b === pair[0]));
    onSelection({ ...selection, pairStart: null, pairs: exists ? selection.pairs.filter(([a, b]) => !(a === pair[0] && b === pair[1]) && !(a === pair[1] && b === pair[0])) : [...selection.pairs, pair].slice(-MAX_PAIR) });
  }
  function choosePair(index: number): void {
    if (grid[index] !== 1) return;
    if (selection.locks.some(lock => lock.source === index)) return;
    cyclePair(index);
  }
  function retarget(lock: ConversionPair, target: number): void {
    onSelection({ ...selection, locks: selection.locks.map(value => value.source === lock.source ? { ...value, target } : value) });
  }
  function autoPick(): void {
    // 自动一圈：取每个象限第一枚活格做锁点，再取几条跨象限的相邻对。
    const seen = new Set<number>();
    const locks: ConversionPair[] = [];
    for (const index of [3 * size + 3, 3 * size + 20, 20 * size + 3, 20 * size + 20]) {
      const hit = nearestAlive(index, grid, size);
      if (hit >= 0 && !seen.has(hit)) { seen.add(hit); locks.push({ source: hit, target: nearestFreeTarget(hit, locks, sourceLattice, targetLattice, size) }); }
    }
    const pairs: [number, number][] = [];
    const lattice = makeLattice('square', size);
    for (const index of grid.reduce((list, value, i) => value ? [...list, i] : list, [] as number[])) {
      if (pairs.length >= 4) break;
      if (seen.has(index)) continue;
      const cell = lattice.cell(index);
      for (const neighbor of lattice.neighbors(cell.x, cell.y, 'wall')) {
        if (grid[neighbor] === 1 && !seen.has(neighbor)) { pairs.push([index, neighbor]); seen.add(index); seen.add(neighbor); break; }
      }
    }
    onSelection({ locks, pairStart: null, pairs });
  }
  function runRehearsal(): void {
    setRehearsal(rehearse(grid, plan.targetGrid, size, sourceLattice, targetLattice, rule, candidateRule, voices, GENERATIONS));
  }

  const targetGrid = plan.targetGrid;
  const finalGrids = rehearsal ? rehearseFinalGrids(grid, targetGrid, size, sourceLattice, targetLattice, rule, candidateRule, GENERATIONS) : null;
  const sourceMarks = useMemo(() => ({
    locks: selection.locks.map(lock => lock.source),
    pairs: selection.pairs,
  }), [selection.locks, selection.pairs]);

  return <div className="conversion-backdrop" role="dialog" aria-modal="true" aria-label="转格工作台">
    <div className="conversion-sheet">
      <header className="conversion-head">
        <div><span className="eyebrow">LATTICE TRANSFER</span><h2>{sourceLattice === 'hex' ? '六角乐句 → 方格细胞' : '方格乐句 → 六角细胞'}</h2></div>
        <div className="conversion-targets" role="group" aria-label="目标格制">
          <button className={targetLattice === 'square' ? 'active' : ''} onClick={() => targetLattice !== 'square' && swapTarget()}>方格格制</button>
          <span className="arrow" aria-hidden="true">→</span>
          <button className={targetLattice === 'hex' ? 'active' : ''} onClick={() => targetLattice !== 'hex' && swapTarget()}>六角格制</button>
        </div>
      </header>

      <div className="conversion-scroll">
      <div className="conversion-body">
        <section className="conversion-stage" aria-label="原格选择">
          <p className="hint">左侧是当前方格，点击格体即可选择。先点锁点，再依次点两格圈出必须相邻的活格对；深色角标为锁点，橙色角标为相邻对。</p>
          <div className="canvas-frame">
            <div className="region-tag tag-0">原方格 · 当前输入</div>
            <SelectionBoard grid={grid} size={size} lattice={sourceLattice} marks={sourceMarks} start={selection.pairStart} seams={wrapping}
              diagonals={diagonalPairs} onLock={cycleLock} onPair={choosePair}/>
            <div className="region-tag tag-2">锁点 = 锁定 · 邻 = 必须相邻</div>
          </div>
          <div className="conversion-actions">
            <button onClick={autoPick}>自动圈出示例</button>
            <button onClick={() => onSelection({ ...selection, pairStart: null })}>清除起点</button>
            <button onClick={reset}>清空选择</button>
          </div>
          <p className="hint" role="status">
            {selection.pairStart === null ? `锁点 ${selection.locks.length} 个 · 相邻对 ${selection.pairs.length} 对` : `相邻对起点 #${selection.pairStart}，再点一枚活格完成。`}
            {!pairsValid && ' 有相邻对包含非活格或与锁点冲突，请调整。'}
          </p>
          {wrapping.length > 0 && <p className="hint seam-note" role="note">
            跨边相邻：{wrapping.map(([a, b]) => `#${a} ↔ #${b}`).join('、')}。这两格在环绕规则下相邻，画面上隔着一条边界。
          </p>}
          {diagonalPairs.length > 0 && <p className="hint seam-note" role="note">
            斜向相邻：{diagonalPairs.map(([a, b]) => `#${a} ↔ #${b}`).join('、')}。方格的斜邻在六角格上没有共享边，求解器会尝试用最近的一步换位来保持“仍然相邻”。
          </p>}
        </section>

        <section className="conversion-side" aria-label="方案与排演">
          <div className="conversion-block">
            <h3>锁点 <span className="mono">{selection.locks.length}</span></h3>
            {selection.locks.length === 0 ? <p className="hint">未锁定任何格；求解器会优先按距离就近安放。</p> : <div className="chip-list">
              {selection.locks.map(lock => <div className="chip" key={lock.source}>
                <span className="mono">#{lock.source} → 目标 {lock.target}</span>
                <input aria-label={`原格 ${lock.source} 的目标格`} type="number" min={0} max={size * size - 1} value={lock.target}
                  onChange={event => retarget(lock, Math.max(0, Math.min(size * size - 1, Number(event.target.value))))}/>
                <button aria-label={`取消锁点 ${lock.source}`} onClick={() => cycleLock(lock.source)}>×</button>
              </div>)}
            </div>}
          </div>

          <div className="conversion-block">
            <h3>必须相邻的活格对 <span className="mono">{selection.pairs.length}</span></h3>
            {selection.pairs.length === 0 ? <p className="hint">未圈出相邻对；一条连续乐句断开时，在这里补上约束。</p> : <div className="chip-list">
              {selection.pairs.map(([a, b], position) => <div className="chip" key={`${a}-${b}-${position}`}>
                <span className="mono">#{a} ↔ #{b}</span>
                <button aria-label={`移除相邻对 ${a} ${b}`} onClick={() => onSelection({ ...selection, pairs: selection.pairs.filter((_, i) => i !== position) })}>×</button>
              </div>)}
            </div>}
          </div>

          <div className="conversion-block">
            <label className="distance-field">允许位移
              <input type="range" min={0.5} max={8} step={0.5} value={maxDistance} onChange={event => setMaxDistance(Number(event.target.value))}/>
              <strong className="mono">{maxDistance.toFixed(1)} 格</strong>
            </label>
            <p className="hint">位移按屏幕尺度计算，同一目标格只能容纳一枚原细胞；锁点不受此限。</p>
          </div>

          <div className="conversion-block rule-confirm">
            <h3>新规则确认</h3>
            <p className="hint">{targetLattice === 'hex' ? '六角格只有六个邻居' : '方格有八个邻居'}，计数上限 {countCeiling(targetLattice)}。原规则 {ruleLabel(rule)} 的计数不会自动截断。</p>
            {outOfRange.length > 0 && <p className="rule-warning" role="alert">
              需要重新指定：{outOfRange.map(({ field, count }) => `${field === 'birth' ? '出生' : '存活'} ${count}`).join('、')} 在六角格上没有对应邻居。
            </p>}
            <div className="rule-shortcuts">
              <button onClick={() => setDraftRule({ birth: [2, 3], survive: [3], boundary: rule.boundary })}>六角生命 B23/S3</button>
              <button onClick={() => setDraftRule({ birth: [3], survive: [2, 3], boundary: rule.boundary })}>沿用 B3/S23</button>
              <button onClick={() => setDraftRule({ birth: rule.birth.filter(n => n <= countCeiling(targetLattice)), survive: rule.survive.filter(n => n <= countCeiling(targetLattice)), boundary: rule.boundary })}>保留上限内计数</button>
              <button onClick={() => setDraftRule(null)}>不改动</button>
            </div>
            {candidateRule !== rule && <p className="mono confirm-code">将采用 {ruleLabel(candidateRule)}</p>}
          </div>
        </section>
      </div>

      <div className="conversion-mid">
        <ConversionSummary plan={plan} rehearsal={rehearsal?.frames ?? null}/>
        <div className="conversion-preview">
          <p className="small-label">目标格预览 · {targetLattice === 'hex' ? '六角格' : '方格'} · 小字为原格编号</p>
          <SideBySide source={grid} target={targetGrid} size={size} sourceLattice={sourceLattice} targetLattice={targetLattice}
            labels={new Map(plan.assignments.map(pair => [pair.target, `#${pair.source}`]))}/>
        </div>
      </div>

      <div className="conversion-block rehearsal">
        <h3>排演 · 比较原曲与转换曲的真实事件</h3>
        <p className="hint">两边都按各自的格制跑真实演化与真实映射，逐代给出出生、消亡、音域与声像范围。排演不会改动工作区。</p>
        <button className="rehearse-button" disabled={!ruleReady || !plan.ok || !pairsValid} onClick={runRehearsal}>排演 {GENERATIONS} 代</button>
        {rehearsal && <>
          <div className="rehearsal-table" role="table" aria-label="逐代排演对照">
            <div className="rehearsal-legend" role="row"><span>代</span><span>原曲 · 方格</span><span>转换曲 · 六角</span><span>差异</span></div>
            {rehearsal.frames.map(frame => <div className="rehearsal-row" role="row" key={frame.generation}>
              <span className="mono">{frame.generation}</span>
              <span>{noteSummaryLine(frame.source)}</span>
              <span>{noteSummaryLine(frame.target)}</span>
              <span className="mono divergence">{frame.divergence}</span>
            </div>)}
          </div>
          {finalGrids && <div className="rehearsal-canvases">
            <div><p className="small-label">原曲 · 方格第 {GENERATIONS} 代</p>
              <GridCanvas grid={finalGrids.source} size={size} latticeKind={sourceLattice} events={rehearsal.frames.at(-1)?.source.events ?? []} disabled onPaint={() => {}} ariaLabel="原曲终态"/>
            </div>
            <div><p className="small-label">转换曲 · {targetLattice === 'hex' ? '六角' : '方'}格第 {GENERATIONS} 代</p>
              <GridCanvas grid={finalGrids.target} size={size} latticeKind={targetLattice} events={rehearsal.frames.at(-1)?.target.events ?? []} disabled onPaint={() => {}} ariaLabel="转换曲终态"/>
            </div>
          </div>}
        </>}
      </div>

      </div>
      <footer className="conversion-foot">
        <p className={plan.ok ? 'plan-status ok' : 'plan-status'} role="status">
          {plan.ok ? `可转换：${plan.placed}/${plan.alive} 格落位 · 总位移 ${plan.totalShift.toFixed(1)} 格（平均 ${plan.averageShift.toFixed(2)} 格）· 逐格吸附会撞 ${plan.snapCollisions} 格` : `暂不可转换：${plan.violations[0] ?? '还有格未落位'}`}
        </p>
        <button onClick={() => { reset(); onCancel(); }}>取消转换</button>
        <button className="apply-button" disabled={!canApply || !pairsValid} onClick={() => {
          if (!canApply || !rehearsal) return;
          onApply({ plan, targetLattice, rule: candidateRule, pairs: plan.assignments, rehearsal });
          setRehearsal(null); setDraftRule(null);
        }}>确认转换并采用</button>
      </footer>
    </div>
  </div>;
}

/** 预置规则只是给个起点，不参与求解。 */

function nearestAlive(index: number, grid: number[], size: number): number {
  if (grid[index] === 1) return index;
  let best = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] !== 1) continue;
    const distance = Math.hypot(i % size - index % size, Math.floor(i / size) - Math.floor(index / size));
    if (distance < bestDistance) { best = i; bestDistance = distance; }
  }
  return best;
}

function nearestFreeTarget(source: number, locks: ConversionPair[], sourceKind: LatticeKind, targetKind: LatticeKind, size: number): number {
  const a = makeLattice(sourceKind, size).center(source);
  const taken = new Set(locks.map(lock => lock.target));
  let best = 0;
  let bestDistance = Infinity;
  for (let candidate = 0; candidate < size * size; candidate++) {
    if (taken.has(candidate)) continue;
    const b = makeLattice(targetKind, size).center(candidate);
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    if (distance < bestDistance) { best = candidate; bestDistance = distance; }
  }
  return best;
}

/** 选择用的方格画布：复用 GridCanvas 的命中与绘制，只把点击转成锁点/相邻对。 */
function SelectionBoard({ grid, size, lattice, marks, start, seams, diagonals, onLock, onPair }: {
  grid: number[]; size: number; lattice: LatticeKind; marks: { locks: number[]; pairs: [number, number][] }; start: number | null;
  seams: [number, number][]; diagonals: [number, number][];
  onLock: (index: number) => void; onPair: (index: number) => void;
}) {
  const [tool, setTool] = useState<'lock' | 'pair'>('lock');
  return <div className="selection-board">
    <div className="selection-tools" role="group" aria-label="选择工具">
      <button className={tool === 'lock' ? 'active' : ''} onClick={() => setTool('lock')}>锁点工具</button>
      <button className={tool === 'pair' ? 'active' : ''} onClick={() => setTool('pair')}>相邻对工具</button>
      <span className="hint">{start === null ? '点两格圈一对' : `起点 #${start}`}</span>
    </div>
    {tool === 'lock'
      ? <GridCanvas grid={grid} size={size} latticeKind={lattice} events={[]} disabled={false} onPaint={() => {}}
          onSelect={onLock} marks={{ locks: marks.locks, pairs: [] }} ariaLabel={`${lattice === 'hex' ? '六角' : '方'}格选择 · 锁点工具`}/>
      : <GridCanvas grid={grid} size={size} latticeKind={lattice} events={[]} disabled={false} onPaint={() => {}}
          onSelect={onPair} marks={{ locks: [], pairs: marks.pairs }} seams={seams} diagonals={diagonals} ariaLabel={`${lattice === 'hex' ? '六角' : '方'}格选择 · 相邻对工具`}/>}
  </div>;
}


/** 目标预览：方格原样与六角目标并排，六角格上保留原格编号，便于逐格核对。 */
function SideBySide({ source, target, size, sourceLattice, targetLattice, labels }: {
  source: number[]; target: number[]; size: number; sourceLattice: LatticeKind; targetLattice: LatticeKind; labels: Map<number, string>;
}) {
  return <div className="preview-pair">
    <div>
      <p className="small-label">原{sourceLattice === 'hex' ? '六角格' : '方格'}</p>
      <GridCanvas grid={source} size={size} latticeKind={sourceLattice} events={[]} disabled onPaint={() => {}} ariaLabel="原格预览"/>
    </div>
    <div>
      <p className="small-label">目标{targetLattice === 'hex' ? '六角格' : '方格'}</p>
      <GridCanvas grid={target} size={size} latticeKind={targetLattice} events={[]} disabled onPaint={() => {}}
        originLabels={labels} ariaLabel="目标格预览"/>
    </div>
  </div>;
}
