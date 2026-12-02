import { useRef, useState } from 'react';
import type { BandDocument, CellEvent, ConversionSnapshot, Grid, LatticeOrigin, LatticeKind, Note } from '../shared/types';
import { copyDocument } from '../shared/copy';
import { makeLattice } from '../shared/grid';
import { defaultRule } from '../features/rules';
import { makePattern } from '../features/grid';
import { defaultVoices } from '../features/mapping';
import { defaultRhythm } from '../features/rhythm';

export function initialDocument(): BandDocument {
  return { size: 24, lattice: 'square', seed: makePattern('garden', 24, 47, 'square'), rule: structuredClone(defaultRule), voices: structuredClone(defaultVoices), rhythm: defaultRhythm() };
}
export function latticeFor(kind: LatticeKind, size: number) {
  return makeLattice(kind, size);
}
export function useBand() {
  const [document, setDocument] = useState(initialDocument);
  const [grid, setGrid] = useState<Grid>(() => [...document.seed]);
  const [generation, setGeneration] = useState(0);
  const [events, setEvents] = useState<CellEvent[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const current = useRef({ document, grid, generation, origin: null as (LatticeOrigin | null)[] | null });
  function updateDocument(next: BandDocument) {
    current.current.document = next;
    setDocument(next);
  }
  function updateGrid(next: Grid, nextGeneration = current.current.generation) {
    current.current.grid = next;
    current.current.generation = nextGeneration;
    setGrid(next);
    setGeneration(nextGeneration);
  }
  function restoreOrigin(next: (LatticeOrigin | null)[]) { current.current.origin = next; }
  function restore(next: ConversionSnapshot) {
    updateDocument(copyDocument(next.document));
    updateGrid([...next.grid], next.generation);
    setEvents(structuredClone(next.events));
    setNotes(structuredClone(next.notes));
    current.current.origin = structuredClone(next.origin);
  }
  return { document, grid, generation, events, notes, current, updateDocument, updateGrid, setEvents, setNotes, restoreOrigin, restore };
}
