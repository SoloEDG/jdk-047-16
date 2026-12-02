import type { BandDocument, PerformanceFrame, LatticeKind } from './types';

export function copyDocument(document: BandDocument): BandDocument {
  return structuredClone(document);
}

export function frameDocument(frame: PerformanceFrame, size: number, lattice: LatticeKind): BandDocument {
  return {
    size,
    lattice,
    seed: [...frame.input],
    rule: structuredClone(frame.rule),
    voices: structuredClone(frame.voices),
    rhythm: structuredClone(frame.rhythm),
  };
}
