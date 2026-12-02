import { useEffect, useMemo, useRef } from 'react';
import type { CellEvent, Grid, LatticeKind } from '../../../shared/types';
import { makeLattice, tracePath } from '../../../shared/grid';
import { drawGrid, hitTest, makeLayout } from '../lib/render';
import type { Layout } from '../lib/render';

interface Props {
  grid: Grid;
  size: number;
  latticeKind: LatticeKind;
  events: CellEvent[];
  disabled: boolean;
  onPaint: (from: number, to: number, value: number) => void;
  /** 选择模式：给了 onSelect 时点击只选中格子，不改网格。 */
  onSelect?: (index: number) => void;
  /** 转格预演：叠加原格轮廓与落点标记。 */
  ghost?: Grid;
  ghostLattice?: LatticeKind;
  marks?: { locks: number[]; pairs: [number, number][] };
  /** 环绕跨边的相邻对：画一条沿边界的弧线。 */
  seams?: [number, number][];
  /** 方格斜邻在六角格上不相接：用点线标出，求解时会重新找相邻位。 */
  diagonals?: [number, number][];
  originLabels?: Map<number, string>;
  /** 目标格预览时需要把原格轮廓画在另一格制上，已由 ghost 处理。 */
  ariaLabel?: string;
}

const CANVAS = 624;
const PADDING = 6;
const GHOST_COLOR = 'rgba(54,126,137,0.46)';
const MARK_COLOR = '#b0702a';

export function GridCanvas({ grid, size, latticeKind, events, disabled, onPaint, onSelect, ghost, ghostLattice, marks, seams, diagonals, originLabels, ariaLabel }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<{ last: number; value: number } | null>(null);
  const layout = useMemo(() => makeLayout(makeLattice(latticeKind, size), CANVAS, CANVAS, PADDING), [latticeKind, size]);

  useEffect(() => {
    const context = canvasRef.current?.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, CANVAS, CANVAS);
    if (ghost && ghostLattice) drawGhosts(context, layout, ghost, makeLattice(ghostLattice, size));
    const status = new Map<number, 'lock' | 'pair'>();
    for (const index of marks?.locks ?? []) status.set(index, 'lock');
    for (const [a, b] of marks?.pairs ?? []) {
      if (!status.has(a)) status.set(a, 'pair');
      if (!status.has(b)) status.set(b, 'pair');
    }
    // 相邻对：用虚线把两端相连，表示“转换后必须继续保持相邻”。
    for (const [a, b] of marks?.pairs ?? []) {
      const from = projectCenter(layout, a);
      const to = projectCenter(layout, b);
      context.strokeStyle = MARK_COLOR;
      context.lineWidth = 1.5;
      context.setLineDash([5, 4]);
      context.beginPath();
      context.moveTo(from.x, from.y);
      context.lineTo(to.x, to.y);
      context.stroke();
    }
    context.setLineDash([]);
    // 跨边相邻：沿画布边界画一条弧，表示这两格在环绕规则下共享一条边。
    for (const [a, b] of seams ?? []) {
      const from = projectCenter(layout, a);
      const to = projectCenter(layout, b);
      const edge = nearestEdge(from, to);
      context.strokeStyle = 'rgba(176,112,42,.85)';
      context.lineWidth = 2;
      context.setLineDash([2, 4]);
      context.beginPath();
      context.moveTo(from.x, from.y);
      context.quadraticCurveTo(edge.x, edge.y, to.x, to.y);
      context.stroke();
    }
    // 方格的斜邻在六角格上不接边：用点线提示求解器需要挪位。
    for (const [a, b] of diagonals ?? []) {
      const from = projectCenter(layout, a);
      const to = projectCenter(layout, b);
      context.strokeStyle = 'rgba(140,148,158,.9)';
      context.lineWidth = 1.5;
      context.setLineDash([3, 3]);
      context.beginPath();
      context.moveTo(from.x, from.y);
      context.lineTo(to.x, to.y);
      context.stroke();
    }
    context.setLineDash([]);
    drawGrid(context, layout, grid, events, {
      highlight: [...status.keys()],
      status,
      labels: originLabels,
    });
  }, [grid, size, latticeKind, events, ghost, ghostLattice, marks, seams, diagonals, originLabels, layout]);

  function projectCenter(current: Layout, index: number) {
    const center = current.lattice.center(index);
    return { x: center.x * current.scale + current.offsetX, y: center.y * current.scale + current.offsetY };
  }

  /** 取两点连线与画布边界最近的交点，作为跨边弧线的控制点。 */
  function nearestEdge(from: { x: number; y: number }, to: { x: number; y: number }) {
    const control = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const distances = [
      { edge: 'top', d: control.y },
      { edge: 'bottom', d: CANVAS - control.y },
      { edge: 'left', d: control.x },
      { edge: 'right', d: CANVAS - control.x },
    ].sort((a, b) => a.d - b.d);
    const nearest = distances[0].edge;
    if (nearest === 'top' || nearest === 'bottom') return { x: control.x, y: nearest === 'top' ? 0 : CANVAS };
    return { x: nearest === 'left' ? 0 : CANVAS, y: control.y };
  }

  function locate(event: React.PointerEvent<HTMLCanvasElement>): number {
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) * (CANVAS / box.width);
    const y = (event.clientY - box.top) * (CANVAS / box.height);
    return hitTest(layout, x, y);
  }

  function apply(index: number) {
    const current = stroke.current;
    if (!current || index < 0 || index === current.last) return;
    // 补齐两格之间的真实路径，六角格拖动不会跳过相邻格。
    for (const cell of tracePath(layout.lattice, current.last, index)) onPaint(cell, cell, current.value);
    current.last = index;
  }

  return <canvas ref={canvasRef} width={CANVAS} height={CANVAS}
    aria-label={ariaLabel ?? `${size}乘${size}${latticeKind === 'hex' ? '六角' : '方'}格演化网格，点击或拖动绘制细胞`}
    className="grid-canvas"
    role="img"
    onPointerDown={event => {
      if (disabled || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      const index = locate(event);
      if (index < 0) return;
      if (onSelect) { onSelect(index); return; }
      stroke.current = { last: index, value: grid[index] ? 0 : 1 };
      onPaint(index, index, stroke.current.value);
    }}
    onPointerMove={event => { if (!disabled && stroke.current && !onSelect) apply(locate(event)); }}
    onPointerUp={() => { stroke.current = null; }}
    onPointerCancel={() => { stroke.current = null; }}
    onLostPointerCapture={() => { stroke.current = null; }} />;
}

/** 原格是另一种格制：把原格多边形按格面范围映射到当前画布。 */
function drawGhosts(context: CanvasRenderingContext2D, layout: Layout, ghost: Grid, ghostLattice: ReturnType<typeof makeLattice>) {
  const currentBounds = layout.lattice.bounds();
  const ghostBounds = ghostLattice.bounds();
  const scaleX = (currentBounds.maxX - currentBounds.minX) / (ghostBounds.maxX - ghostBounds.minX);
  const scaleY = (currentBounds.maxY - currentBounds.minY) / (ghostBounds.maxY - ghostBounds.minY);
  // 用格面中心对齐，而不是左上角，六角格的奇偶行偏移才不会倾斜。
  const offsetX = (currentBounds.minX + currentBounds.maxX) / 2 - (ghostBounds.minX + ghostBounds.maxX) / 2 * scaleX;
  const offsetY = (currentBounds.minY + currentBounds.maxY) / 2 - (ghostBounds.minY + ghostBounds.maxY) / 2 * scaleY;
  context.strokeStyle = GHOST_COLOR;
  context.lineWidth = 1;
  context.setLineDash([3, 3]);
  for (let index = 0; index < ghostLattice.count; index++) {
    if (!ghost[index]) continue;
    context.beginPath();
    ghostLattice.polygon(index).forEach((point, i) => {
      const x = (point.x * scaleX + offsetX) * layout.scale + layout.offsetX;
      const y = (point.y * scaleY + offsetY) * layout.scale + layout.offsetY;
      if (i) context.lineTo(x, y); else context.moveTo(x, y);
    });
    context.closePath();
    context.stroke();
  }
  context.setLineDash([]);
}
