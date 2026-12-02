import type { CellEvent, Note, Voice } from '../../../shared/types';
import { makeLattice } from '../../../shared/grid';

const scale = [0, 2, 4, 7, 9];

/**
 * 音高与声像都从格心在整块舞台上的实际位置推导：
 * 横向坐标决定声像，纵向层次决定音高，象限决定声部。
 * 因此方格与六角格的同一枚事件在同一处发声，转换后的乐句可逐音对照。
 */
export function mapEvents(events: CellEvent[], voices: Voice[], size: number, latticeKind: 'square' | 'hex' = 'square'): Note[] {
  const lattice = makeLattice(latticeKind, size);
  const counts = [0, 0, 0, 0];
  const notes: Note[] = [];
  for (const event of events) {
    const region = lattice.regionAt(event.index);
    const voice = voices[region];
    if (voice.muted || counts[region] >= 8) continue;
    counts[region]++;
    const height = lattice.heightAt(event.index);
    // 越高音越高；rank 把整块舞台的纵向层次切成 24 档。
    const rank = Math.max(0, Math.min(23, Math.floor((1 - height) * 23)));
    const midi = Math.min(108, voice.root + Math.floor(rank / scale.length) * 12 + scale[rank % scale.length]);
    notes.push({
      index: event.index, region, kind: event.kind, instrument: voice[event.kind], midi,
      pan: lattice.panAt(event.index),
      gain: voice.gain * (event.kind === 'death' ? 0.55 : 1),
      duration: event.kind === 'birth' ? 0.24 : 0.12,
    });
  }
  return notes;
}
