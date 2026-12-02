export type Grid = number[];
export type Boundary = 'wrap' | 'wall';
export type LatticeKind = 'square' | 'hex';
export interface Rule { birth: number[]; survive: number[]; boundary: Boundary }
export type Instrument = 'bell' | 'pluck' | 'bass' | 'drum';
export type EventKind = 'birth' | 'death';
export interface CellEvent { index: number; x: number; y: number; kind: EventKind }
export interface Voice {
  name: string;
  birth: Instrument;
  death: Instrument;
  root: number;
  gain: number;
  muted: boolean;
}
export interface Rhythm { bpm: number; gates: boolean[][] }
export interface BandDocument {
  size: number;
  lattice: LatticeKind;
  seed: Grid;
  rule: Rule;
  voices: Voice[];
  rhythm: Rhythm;
}
export interface Note {
  index: number;
  region: number;
  kind: EventKind;
  instrument: Instrument;
  midi: number;
  pan: number;
  gain: number;
  duration: number;
}
export interface PerformanceFrame {
  generation: number;
  input: Grid;
  rule: Rule;
  voices: Voice[];
  rhythm: Rhythm;
  outputHash: string;
}
/** 一段乐句的来源：它从哪种格制、经由哪些原格落点转来。 */
export interface PerformanceSource {
  lattice: LatticeKind;
  pairs: ConversionPair[];
  rule: Rule;
}
export interface PerformanceFrameSource extends PerformanceSource {
  id: string;
}
export interface Performance {
  version: 1;
  id: string;
  name: string;
  created: string;
  size: number;
  lattice: LatticeKind;
  /** 旧方格演出没有来源记录，重放时按原方格格制执行。 */
  source?: PerformanceSource;
  frames: PerformanceFrame[];
}
export interface Evolution {
  grid: Grid;
  events: CellEvent[];
}
export interface LatticeOrigin {
  lattice: LatticeKind;
  index: number;
}
/** 一次转格中，一枚原细胞从方格（或六角格）落到目标格的对应关系。 */
export interface ConversionPair {
  source: number;
  target: number;
}
export interface ConversionSnapshot {
  document: BandDocument;
  grid: Grid;
  generation: number;
  origin: (LatticeOrigin | null)[];
  events: CellEvent[];
  notes: Note[];
}
