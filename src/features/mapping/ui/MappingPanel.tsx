import type { LatticeKind, Note, Voice } from '../../../shared/types';
import { VoiceStrip } from './VoiceStrip';
interface Props { voices: Voice[]; notes: Note[]; disabled: boolean; latticeKind: LatticeKind; onChange: (voices: Voice[]) => void }
export function MappingPanel({ voices, notes, disabled, latticeKind, onChange }: Props) {
  return <section className="panel mapping-panel" aria-label="声部映射">
    <div className="section-heading"><h2>声部映射</h2><span className="small-label">{latticeKind === 'hex' ? '六角象限 / 五声音阶' : '四象限 / 五声音阶'}</span></div>
    <div>{voices.map((voice, region) => <VoiceStrip key={region} voice={voice} region={region} disabled={disabled} noteCount={notes.filter(note => note.region === region).length} onChange={next => onChange(voices.map((value, index) => index === region ? next : value))}/>)}</div>
    <p className="hint">音高由格心在舞台上的实际纵向层次决定，声像由实际横向位置决定；{latticeKind === 'hex' ? '六角格的奇偶行错位也计入位置。' : '方格与六角格使用同一套位置映射。'}</p>
  </section>;
}
