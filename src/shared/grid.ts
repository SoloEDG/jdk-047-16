import type { Boundary, CellEvent, Grid, LatticeKind } from './types';

/** 边长 1/√3 的尖顶六边形，横向格距 1、行距 √3/2；两种格制的相邻格心距离都是 1。 */
const HEX_VERTEX_RADIUS = Math.sqrt(3) / 3;
const HEX_ROW_PITCH = Math.sqrt(3) / 2;
const HEX_ROW_OFFSET = 0.5;

export interface Point { x: number; y: number }
export interface Bounds { minX: number; minY: number; maxX: number; maxY: number }

/**
 * 两种格制的几何都在这里定义：
 * 画布、命中、邻接、声像/音高、转格位移全部读同一份格心坐标。
 */
export interface Lattice {
  kind: LatticeKind;
  label: string;
  neighborLabel: string;
  size: number;
  count: number;
  directions: ReadonlyArray<Point>;
  cell(index: number): Point;
  index(x: number, y: number): number;
  inside(x: number, y: number): boolean;
  neighbors(x: number, y: number, boundary: Boundary): number[];
  step(x: number, y: number, dx: number, dy: number, boundary: Boundary): Point | null;
  /** 以格为单位（相邻格心距离 = 1）的物理格心。 */
  center(index: number): Point;
  polygon(index: number): Point[];
  bounds(): Bounds;
  /** 声部象限：以格面中心为原点。 */
  regionAt(index: number): number;
  /** 归一化横向位置 -1..1，用于声像。 */
  panAt(index: number): number;
  /** 归一化纵向层次 0..1（0 为顶部），用于音高。 */
  heightAt(index: number): number;
  /** 画布归一化坐标，长边铺满 [-1,1]；方格与六角格同尺度。 */
  screen(index: number): Point;
  /** 屏幕上相邻格心的归一化距离，用于把转格位移换回格数。 */
  screenStep(): number;
}

const SQUARE_DIRECTIONS: Point[] = [
  { x: -1, y: -1 }, { x: 0, y: -1 }, { x: 1, y: -1 },
  { x: -1, y: 0 }, { x: 1, y: 0 },
  { x: -1, y: 1 }, { x: 0, y: 1 }, { x: 1, y: 1 },
];

// odd-r 偏移：奇数行右移半格，邻接方向随行号奇偶变化。
const HEX_DIRECTIONS_EVEN: Point[] = [
  { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: -1 }, { x: -1, y: -1 }, { x: 0, y: 1 }, { x: -1, y: 1 },
];
const HEX_DIRECTIONS_ODD: Point[] = [
  { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 1, y: -1 }, { x: 0, y: -1 }, { x: 1, y: 1 }, { x: 0, y: 1 },
];
const cache = new Map<string, Lattice>();

function hexCenter(x: number, y: number): Point {
  return { x: x + (y & 1) * HEX_ROW_OFFSET, y: y * HEX_ROW_PITCH };
}

function squareCenter(x: number, y: number): Point {
  return { x, y };
}

function polygonBounds(polygons: Point[][]): Bounds {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const polygon of polygons) {
    for (const point of polygon) {
      if (point.x < minX) minX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.x > maxX) maxX = point.x;
      if (point.y > maxY) maxY = point.y;
    }
  }
  return { minX, minY, maxX, maxY };
}

export function makeLattice(kind: LatticeKind, size: number): Lattice {
  const key = `${kind}:${size}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const count = size * size;
  const centers: Point[] = [];
  const polygons: Point[][] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const center = kind === 'hex' ? hexCenter(x, y) : squareCenter(x, y);
      centers.push(center);
      if (kind === 'hex') {
        const points: Point[] = [];
        for (let i = 0; i < 6; i++) {
          const angle = -Math.PI / 2 + i * Math.PI / 3;
          points.push({
            x: center.x + HEX_VERTEX_RADIUS * Math.cos(angle),
            y: center.y + HEX_VERTEX_RADIUS * Math.sin(angle),
          });
        }
        polygons.push(points);
      } else {
        polygons.push([
          { x: center.x - 0.5, y: center.y - 0.5 },
          { x: center.x + 0.5, y: center.y - 0.5 },
          { x: center.x + 0.5, y: center.y + 0.5 },
          { x: center.x - 0.5, y: center.y + 0.5 },
        ]);
      }
    }
  }
  const bounds = polygonBounds(polygons);
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  const halfWidth = (bounds.maxX - bounds.minX) / 2;
  const halfHeight = (bounds.maxY - bounds.minY) / 2;
  // 方形画布按长边铺满，所以两种格制都用同一个归一化尺度比较“屏幕距离”。
  const maxHalf = Math.max(halfWidth, halfHeight) || 1;
  const screens = centers.map(point => ({
    x: (point.x - centerX) / maxHalf,
    y: (point.y - centerY) / maxHalf,
  }));

  function inside(x: number, y: number): boolean {
    return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < size && y >= 0 && y < size;
  }
  const lattice: Lattice = {
    kind,
    label: kind === 'hex' ? '六角格' : '方格',
    neighborLabel: kind === 'hex' ? '六个邻居' : '八个邻居',
    size,
    count,
    directions: kind === 'hex' ? HEX_DIRECTIONS_EVEN : SQUARE_DIRECTIONS,
    cell(index) {
      return { x: index % size, y: Math.floor(index / size) };
    },
    index(x, y) {
      return y * size + x;
    },
    inside,
    step(x, y, dx, dy, boundary) {
      let nx = x + dx;
      let ny = y + dy;
      if (boundary === 'wrap') {
        nx = ((nx % size) + size) % size;
        ny = ((ny % size) + size) % size;
      }
      return inside(nx, ny) ? { x: nx, y: ny } : null;
    },
    neighbors(x, y, boundary) {
      const dirs = kind === 'hex' ? ((y & 1) ? HEX_DIRECTIONS_ODD : HEX_DIRECTIONS_EVEN) : SQUARE_DIRECTIONS;
      const result: number[] = [];
      for (const dir of dirs) {
        let nx = x + dir.x;
        let ny = y + dir.y;
        if (boundary === 'wrap') {
          nx = ((nx % size) + size) % size;
          ny = ((ny % size) + size) % size;
        }
        if (inside(nx, ny)) result.push(ny * size + nx);
      }
      return result;
    },
    center(index) {
      return centers[index];
    },
    polygon(index) {
      return polygons[index];
    },
    bounds() {
      return bounds;
    },
    regionAt(index) {
      const point = centers[index];
      return (point.y >= centerY ? 2 : 0) + (point.x >= centerX ? 1 : 0);
    },
    panAt(index) {
      return Math.max(-1, Math.min(1, (centers[index].x - centerX) / (halfWidth || 1)));
    },
    heightAt(index) {
      return Math.max(0, Math.min(1, (centers[index].y - bounds.minY) / ((bounds.maxY - bounds.minY) || 1)));
    },
    screen(index) {
      return screens[index];
    },
    screenStep() {
      return 1 / maxHalf;
    },
  };
  cache.set(key, lattice);
  return lattice;
}

export function emptyGrid(lattice: Lattice): Grid {
  return Array<number>(lattice.count).fill(0);
}

export function gridHash(grid: Grid): string {
  let hash = 2166136261;
  for (const value of grid) {
    hash ^= value;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function population(grid: Grid): number {
  return grid.reduce((sum, value) => sum + value, 0);
}

/** 旧方格调用点使用；新代码直接用 lattice.regionAt(index)。 */
export function regionAt(x: number, y: number, size: number): number {
  const lattice = makeLattice('square', size);
  return lattice.regionAt(lattice.index(x, y));
}

export function neighborCount(lattice: Lattice, grid: Grid, index: number, boundary: Boundary): number {
  const cell = lattice.cell(index);
  let count = 0;
  for (const neighbor of lattice.neighbors(cell.x, cell.y, boundary)) count += grid[neighbor];
  return count;
}

/** 格心之间的屏幕距离，单位为一格的间距。 */
export function cellDistance(lattice: Lattice, a: number, b: number): number {
  const p = lattice.center(a);
  const q = lattice.center(b);
  return Math.hypot(p.x - q.x, p.y - q.y);
}

/**
 * 拖动画笔时补齐路径：每一步都落在真实邻格，格间空隙不会跳过格。
 * 使用物理邻接（wall），跨边跳格不出现在屏幕上，因此画笔不环绕。
 */
export function tracePath(lattice: Lattice, from: number, to: number): number[] {
  const result = [from];
  let current = from;
  for (let guard = 0; guard < lattice.count && current !== to; guard++) {
    const cell = lattice.cell(current);
    let best = current;
    let bestDistance = cellDistance(lattice, current, to);
    for (const neighbor of lattice.neighbors(cell.x, cell.y, 'wall')) {
      const distance = cellDistance(lattice, neighbor, to);
      if (distance < bestDistance - 1e-9) { best = neighbor; bestDistance = distance; }
    }
    if (best === current) break;
    result.push(best);
    current = best;
  }
  if (current !== to && !result.includes(to)) result.push(to);
  return result;
}
export function paintPath(grid: Grid, lattice: Lattice, from: number, to: number, value: number): Grid {
  const result = [...grid];
  for (const index of tracePath(lattice, from, to)) result[index] = value;
  return result;
}

export function eventFor(lattice: Lattice, index: number, kind: CellEvent['kind']): CellEvent {
  const cell = lattice.cell(index);
  return { index, x: cell.x, y: cell.y, kind };
}
