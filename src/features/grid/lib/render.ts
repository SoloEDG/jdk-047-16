import type { Bounds, Lattice, Point } from '../../../shared/grid';
import type { CellEvent, Grid, LatticeKind, Note } from '../../../shared/types';

export interface Layout {
  lattice: Lattice;
  /** 画布像素坐标到格心的变换。 */
  scale: number;
  offsetX: number;
  offsetY: number;
  bounds: Bounds;
}

export function makeLayout(lattice: Lattice, width: number, height: number, padding = 0): Layout {
  const bounds = lattice.bounds();
  const spanX = bounds.maxX - bounds.minX;
  const spanY = bounds.maxY - bounds.minY;
  const scale = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanY);
  return {
    lattice,
    scale,
    offsetX: (width - spanX * scale) / 2 - bounds.minX * scale,
    offsetY: (height - spanY * scale) / 2 - bounds.minY * scale,
    bounds,
  };
}

export function project(layout: Layout, point: Point): Point {
  return { x: point.x * layout.scale + layout.offsetX, y: point.y * layout.scale + layout.offsetY };
}

/** 绘制时的格体收缩，命中判定读同一个值，保证“看到哪格就点中哪格”。 */
export const CELL_LIFT = 0.94;

export function shrunkPolygon(lattice: Lattice, index: number, lift = CELL_LIFT): Point[] {
  const center = lattice.center(index);
  return lattice.polygon(index).map(point => ({
    x: center.x + (point.x - center.x) * lift,
    y: center.y + (point.y - center.y) * lift,
  }));
}

/** 画布内命中：只认六边形/方格本体，格间空隙（包括绘制收缩的缝）不吸附到邻近格。 */
export function hitTest(layout: Layout, x: number, y: number): number {
  const lattice = layout.lattice;
  const point = { x: (x - layout.offsetX) / layout.scale, y: (y - layout.offsetY) / layout.scale };
  // 先按物理距离缩小候选，再逐格体精判；六边形会与邻格相接，必须用收缩后的轮廓。
  let best = -1;
  let bestDistance = Infinity;
  for (let index = 0; index < lattice.count; index++) {
    const center = lattice.center(index);
    const distance = Math.hypot(center.x - point.x, center.y - point.y);
    if (distance < bestDistance) { bestDistance = distance; best = index; }
  }
  if (best < 0) return -1;
  return pointInPolygon(shrunkPolygon(lattice, best), point.x, point.y) ? best : -1;
}

function pointInPolygon(polygon: Point[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function drawGrid(
  context: CanvasRenderingContext2D,
  layout: Layout,
  grid: Grid,
  events: CellEvent[],
  options: { ghost?: CellEvent[]; origin?: CellEvent[]; highlight?: number[]; labels?: Map<number, string>; status?: Map<number, 'lock' | 'pair'> } = {},
): void {
  const lattice = layout.lattice;
  const colors = ['#367e89', '#d77b60', '#7472a3', '#af8d4e'];
  const changed = new Map(events.map(event => [event.index, event.kind]));
  const highlighted = new Set(options.highlight ?? []);
  const status = options.status ?? new Map();
  const labels = options.labels ?? new Map();

  context.clearRect(0, 0, context.canvas.width, context.canvas.height);

  // 所有格体用同一收缩比例，命中判定读同一个 CELL_LIFT，所见即所点。
  for (let index = 0; index < lattice.count; index++) {
    const region = lattice.regionAt(index);
    const alive = grid[index] === 1;
    const death = changed.get(index) === 'death';
    const points = shrunkPolygon(lattice, index).map(point => project(layout, point));
    context.beginPath();
    points.forEach((point, i) => i ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y));
    context.closePath();
    context.fillStyle = alive ? colors[region] : death ? '#dfbfb4' : highlighted.has(index) ? '#e6eef1' : '#e7e9eb';
    context.fill();
    if (alive && highlighted.has(index)) { context.strokeStyle = '#26414f'; context.lineWidth = 2; context.stroke(); }
  }

  // 转格对照：浅描原格轮廓，并在锁点/活格对上标记。
  for (const ghost of options.ghost ?? []) {
    const polygon = lattice.polygon(ghost.index);
    context.beginPath();
    polygon.forEach((point, i) => {
      const projected = project(layout, point);
      if (i) context.lineTo(projected.x, projected.y); else context.moveTo(projected.x, projected.y);
    });
    context.closePath();
    context.strokeStyle = 'rgba(54,126,137,0.35)';
    context.setLineDash([3, 3]);
    context.lineWidth = 1;
    context.stroke();
    context.setLineDash([]);
  }

  // 出生点：白色小圆；锁点与相邻对：角标。
  for (const [index, kind] of changed) {
    if (kind !== 'birth') continue;
    const center = project(layout, lattice.center(index));
    context.fillStyle = '#fff6df';
    context.beginPath();
    context.arc(center.x, center.y, layout.scale * 0.045, 0, Math.PI * 2);
    context.fill();
  }
  for (const index of options.highlight ?? []) {
    const center = project(layout, lattice.center(index));
    const tag = status.get(index);
    if (!tag) continue;
    context.fillStyle = tag === 'lock' ? '#26414f' : '#c98a3f';
    context.beginPath();
    context.arc(center.x + layout.scale * 0.28, center.y - layout.scale * 0.28, layout.scale * 0.11, 0, Math.PI * 2);
    context.fill();
  }

  // 原格编号小字，仅用于转格对照时辨认落点。
  if (labels.size) {
    context.fillStyle = '#43525f';
    context.font = `${Math.max(7, layout.scale * 0.22)}px 'IBM Plex Mono', monospace`;
    context.textAlign = 'center';
    for (const [index, text] of labels) {
      const center = project(layout, lattice.center(index));
      context.fillText(text, center.x, center.y + layout.scale * 0.1);
    }
  }
}

export function noteSummary(notes: Note[]): { births: number; deaths: number; midi: string; pan: string } {
  const births = notes.filter(note => note.kind === 'birth');
  const deaths = notes.filter(note => note.kind === 'death');
  const midi = notes.length ? `${Math.min(...notes.map(n => n.midi))}..${Math.max(...notes.map(n => n.midi))}` : '—';
  const pans = notes.length ? notes.map(n => n.pan) : [0];
  const pan = `${Math.min(...pans).toFixed(2)}..${Math.max(...pans).toFixed(2)}`;
  return { births: births.length, deaths: deaths.length, midi, pan };
}

export type { LatticeKind };
