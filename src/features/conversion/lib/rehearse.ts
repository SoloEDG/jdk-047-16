import type { CellEvent, LatticeKind, Note, Rule, Voice } from '../../../shared/types';
import { makeLattice } from '../../../shared/grid';
import { evolve } from '../../grid/lib/evolve';
import { mapEvents } from '../../mapping/lib/mapEvents';

export interface EventSummary {
  births: number;
  deaths: number;
  notes: number;
  midi: [number, number] | null;
  pan: [number, number] | null;
  byRegion: number[];
  events: CellEvent[];
  notesDetail: Note[];
}

export interface RehearsalFrame {
  generation: number;
  source: EventSummary;
  target: EventSummary;
  /** 出生与消亡数的绝对差，便于一眼看出两种格制下演化的分歧。 */
  divergence: number;
}

export interface Rehearsal {
  frames: RehearsalFrame[];
  sourceGrid: number[];
  targetGrid: number[];
  sourceLattice: LatticeKind;
  targetLattice: LatticeKind;
}

function summarize(events: CellEvent[], notes: Note[]): EventSummary {
  const births = events.filter(event => event.kind === 'birth').length;
  const deaths = events.length - births;
  const byRegion = [0, 0, 0, 0];
  for (const note of notes) byRegion[note.region]++;
  const midi = notes.length ? [Math.min(...notes.map(n => n.midi)), Math.max(...notes.map(n => n.midi))] as [number, number] : null;
  const pan = notes.length ? [Math.min(...notes.map(n => n.pan)), Math.max(...notes.map(n => n.pan))] as [number, number] : null;
  return { births, deaths, notes: notes.length, midi, pan, byRegion, events, notesDetail: notes };
}

/**
 * 预演：原曲按原格制原规则演化，转换曲按目标格制与确认规则演化。
 * 两边都用真实的 evolve 与 mapEvents，不是近似计数。
 */
export function rehearse(
  sourceGrid: number[], targetGrid: number[], size: number,
  sourceLattice: LatticeKind, targetLattice: LatticeKind,
  sourceRule: Rule, targetRule: Rule, voices: Voice[], generations: number,
): Rehearsal {
  const frames: RehearsalFrame[] = [];
  let sourceInput = sourceGrid;
  let targetInput = targetGrid;
  for (let step = 0; step < generations; step++) {
    const sourceOutput = evolve(sourceInput, size, sourceRule, sourceLattice);
    const targetOutput = evolve(targetInput, size, targetRule, targetLattice);
    const source = summarize(sourceOutput.events, mapEvents(sourceOutput.events, voices, size, sourceLattice));
    const target = summarize(targetOutput.events, mapEvents(targetOutput.events, voices, size, targetLattice));
    frames.push({
      generation: step + 1,
      source,
      target,
      divergence: Math.abs(source.births - target.births) + Math.abs(source.deaths - target.deaths),
    });
    sourceInput = sourceOutput.grid;
    targetInput = targetOutput.grid;
  }
  return { frames, sourceGrid, targetGrid, sourceLattice, targetLattice };
}

/** 预演末尾的存活形态，用于显示把两个真实演化结果落回各自画布上。 */
export function rehearseFinalGrids(
  sourceGrid: number[], targetGrid: number[], size: number,
  sourceLattice: LatticeKind, targetLattice: LatticeKind,
  sourceRule: Rule, targetRule: Rule, generations: number,
): { source: number[]; target: number[] } {
  let source = sourceGrid;
  let target = targetGrid;
  for (let i = 0; i < generations; i++) {
    source = evolve(source, size, sourceRule, sourceLattice).grid;
    target = evolve(target, size, targetRule, targetLattice).grid;
  }
  return { source, target };
}

export function noteSummaryLine(summary: EventSummary): string {
  const midi = summary.midi ? `${summary.midi[0]}–${summary.midi[1]}` : '无音';
  const pan = summary.pan ? `${summary.pan[0].toFixed(2)}..${summary.pan[1].toFixed(2)}` : '—';
  return `${summary.births} 出生 · ${summary.deaths} 消亡 · ${summary.notes} 音 · 音高 ${midi} · 声像 ${pan}`;
}

/** 供对照画布使用：把事件换算到各自格制的显示坐标。 */
export function eventsFor(events: CellEvent[], kind: LatticeKind, size: number): CellEvent[] {
  const lattice = makeLattice(kind, size);
  return events.map(event => {
    const cell = lattice.cell(event.index);
    return { ...event, x: cell.x, y: cell.y };
  });
}
