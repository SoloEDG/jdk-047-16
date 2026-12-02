import type { CellEvent, Grid, LatticeKind } from '../../../shared/types';
import { population } from '../../../shared/grid';
import { GridCanvas } from './GridCanvas';
import type { PatternName } from '../model/patterns';

interface Props {
  grid: Grid; size: number; latticeKind: LatticeKind; generation: number; events: CellEvent[]; disabled: boolean;
  onPaint: (from: number, to: number, value: number) => void; onPattern: (pattern: PatternName) => void;
  onConvert: () => void;
  onUndoConversion: (() => void) | null;
  conversionNote: string;
  originLabels?: Map<number, string>;
}
export function GridPanel(props: Props) {
  const births = props.events.filter(event => event.kind === 'birth').length;
  return <section className="grid-panel" aria-label="网格演化">
    <div className="grid-title"><div><span className="eyebrow">CELLULAR STAGE</span><h2>网格演化</h2></div><span className="mono">{String(props.generation).padStart(4, '0')} <small>代</small></span></div>
    <div className="pattern-row"><span>初始图案</span>{([['garden', '花园'], ['gliders', '滑翔'], ['pulse', '脉冲'], ['random', '随机'], ['empty', '清空']] as [PatternName, string][]).map(([value, label]) => <button key={value} disabled={props.disabled} onClick={() => props.onPattern(value)}>{label}</button>)}</div>
    <div className="convert-row">
      <button className="convert-button" disabled={props.disabled} onClick={props.onConvert}>
        {props.latticeKind === 'hex' ? '再次转格 · 六角 ↔ 方格' : '转到六角细胞'}
      </button>
      {props.onUndoConversion && <button className="undo-button" onClick={props.onUndoConversion}>取消转换</button>}
      {props.conversionNote && <p className="hint conversion-note" role="status">{props.conversionNote}</p>}
    </div>
    <div className="canvas-frame">
      <div className="region-tag tag-0">钟琴</div>
      <div className="region-tag tag-1">拨弦</div>
      <GridCanvas grid={props.grid} size={props.size} latticeKind={props.latticeKind} events={props.events} disabled={props.disabled} onPaint={props.onPaint} originLabels={props.originLabels}/>
      <div className="region-tag tag-2">低音</div>
      <div className="region-tag tag-3">打击</div>
    </div>
    <div className="grid-stats">
      <span><i className="dot alive"/>存活 <strong data-testid="population">{population(props.grid)}</strong></span>
      <span><i className="dot birth"/>出生 <strong data-testid="births">{births}</strong></span>
      <span><i className="dot death"/>消亡 <strong data-testid="deaths">{props.events.length - births}</strong></span>
      <span>{props.size} × {props.size} · {props.latticeKind === 'hex' ? '六角 · 六邻' : '方格 · 八邻'}</span>
    </div>
    <p className="hint">点击或拖动增删细胞 · 亮点表示本代出生 · 淡珊瑚表示消亡 · 画布只命中格体，不吸附格间空隙</p>
  </section>;
}
