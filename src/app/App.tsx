import { useEffect, useRef, useState } from 'react';
import type { ConversionSnapshot, Grid, BandDocument, LatticeKind, LatticeOrigin, Performance, PerformanceSource } from '../shared/types';
import { frameDocument } from '../shared/copy';
import { gridHash } from '../shared/grid';
import { RulesPanel } from '../features/rules';
import { GridPanel, evolve, makePattern, paintLine } from '../features/grid';
import type { PatternName } from '../features/grid';
import { MappingPanel, createAudioEngine, mapEvents } from '../features/mapping';
import { RhythmPanel, gateNotes, stepDuration } from '../features/rhythm';
import { RecordingPanel, appendFrame, createTake, exportPerformance, withSource, MAX_FRAMES } from '../features/recording';
import { ConversionPanel } from '../features/conversion';
import type { ConversionPayload, ConversionSelection } from '../features/conversion';
import { useBand } from './useBand';
import { useArchive } from './useArchive';
import { useTransport } from './useTransport';
import { TransportBar } from './TransportBar';

const EMPTY_SELECTION: ConversionSelection = { locks: [], pairStart: null, pairs: [] };

export function App() {
  const band = useBand();
  const archive = useArchive();
  const engine = useRef<ReturnType<typeof createAudioEngine> | null>(null);
  engine.current ??= createAudioEngine();
  const [sound, setSound] = useState(false);
  const audible = useRef(false);
  const [busy, setBusy] = useState(false);
  const operation = useRef(0);
  const [recording, setRecording] = useState(false);
  const take = useRef<Performance | null>(null);
  const [frameCount, setFrameCount] = useState(0);
  const [replaying, setReplaying] = useState(false);
  const [replayIndex, setReplayIndex] = useState(0);
  const replay = useRef<{ take: Performance; index: number; saved: ConversionSnapshot; labels: Map<number, string> | null } | null>(null);
  const randomSeed = useRef(47);
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const [conversionOpen, setConversionOpen] = useState(false);
  const [selection, setSelection] = useState<ConversionSelection>(EMPTY_SELECTION);
  /** 本次转格的来源：原格制、逐格对应、确认后的规则。录制时随演出一起保存。 */
  const source = useRef<PerformanceSource | null>(null);
  /** 确认转换前的完整快照；撤销时原样恢复。 */
  const conversionSnapshot = useRef<ConversionSnapshot | null>(null);
  const [converted, setConverted] = useState(false);
  const [conversionNote, setConversionNote] = useState('');
  const [replayLabels, setReplayLabels] = useState<Map<number, string> | null>(null);
  /** 当前工作区的原格编号：转格后可见，取消转换或复位后清空。 */
  const [originLabels, setOriginLabels] = useState<Map<number, string> | null>(null);

  useEffect(() => () => { engine.current?.dispose(); }, []);

  function latticeOf(document: BandDocument): LatticeKind {
    return document.lattice ?? 'square';
  }
  /** 完整工作区快照：重放结束与取消转换都按它原样恢复，包括画布上的出生/消亡标记与音符。 */
  function snapshot(): ConversionSnapshot {
    const current = band.current.current;
    return {
      document: structuredClone(current.document),
      grid: [...current.grid],
      generation: current.generation,
      origin: structuredClone(current.origin ?? []),
      events: structuredClone(band.events),
      notes: structuredClone(band.notes),
    };
  }
  function finishRecording() {
    if (take.current?.frames.length) archive.store(source.current ? withSource(take.current, source.current) : take.current);
    else archive.setStatus('录制尚未包含演化，可单步或开始演奏。');
    take.current = null;
    setRecording(false);
  }
  function endReplay() {
    const active = replay.current;
    if (active) band.restore(active.saved);
    replay.current = null;
    setReplaying(false);
    setReplayLabels(null);
    archive.setStatus('重放结束，已回到演出前的工作区。');
  }
  function publish(document: BandDocument, input: Grid, generation: number) {
    const output = evolve(input, document.size, document.rule, latticeOf(document));
    const notes = gateNotes(mapEvents(output.events, document.voices, document.size, latticeOf(document)), document.rhythm, generation);
    band.updateGrid(output.grid, generation + 1);
    band.setEvents(output.events);
    band.setNotes(notes);
    if (audible.current) engine.current?.play(notes);
    return output;
  }
  function tick(): number | null {
    const active = replay.current;
    if (active) {
      const frame = active.take.frames[active.index];
      if (!frame) { endReplay(); return null; }
      const lattice = active.take.lattice ?? 'square';
      const document = frameDocument(frame, active.take.size, lattice);
      const verified = evolve(frame.input, document.size, document.rule, lattice);
      if (gridHash(verified.grid) !== frame.outputHash) {
        endReplay(); archive.setStatus('录制校验失败，已恢复工作区。'); return null;
      }
      band.updateDocument(document);
      publish(document, frame.input, frame.generation);
      active.index++;
      setReplayIndex(active.index);
      return stepDuration(frame.rhythm);
    }
    const { document, grid, generation } = band.current.current;
    const output = publish(document, grid, generation);
    if (take.current) {
      take.current = appendFrame(take.current, document, grid, generation, output.grid);
      setFrameCount(take.current.frames.length);
      if (take.current.frames.length === MAX_FRAMES) finishRecording();
    }
    return stepDuration(document.rhythm);
  }
  const transport = useTransport(tick, () => engine.current?.stop());
  async function enableSound(): Promise<boolean> {
    try { await engine.current?.unlock(); return true; }
    catch { archive.setStatus('浏览器未能启动声音，可继续无声演化。'); return false; }
  }
  async function play() {
    if (transport.running) { transport.stop(); return; }
    const token = ++operation.current;
    setBusy(true);
    if (soundRef.current) audible.current = await enableSound();
    if (token === operation.current) transport.start();
    setBusy(false);
  }
  function reset() {
    operation.current++;
    transport.stop();
    if (replay.current) endReplay();
    else { band.updateGrid([...band.current.current.document.seed], 0); band.setEvents([]); band.setNotes([]); band.restoreOrigin([]); setOriginLabels(null); }
  }
  function pattern(name: PatternName) {
    transport.stop();
    const document = band.current.current.document;
    const grid = makePattern(name, document.size, randomSeed.current++, latticeOf(document));
    band.updateDocument({ ...document, seed: [...grid] });
    band.updateGrid(grid, 0); band.setEvents([]); band.setNotes([]); band.restoreOrigin([]);
    source.current = null; conversionSnapshot.current = null; setConverted(false); setConversionNote(''); setOriginLabels(null);
  }
  function paint(from: number, to: number, value: number) {
    const document = band.current.current.document;
    const grid = paintLine(band.current.current.grid, document.size, from, to, value, latticeOf(document));
    band.updateGrid(grid);
    if (band.current.current.generation === 0) {
      band.updateDocument({ ...document, seed: [...grid] });
      // 手动改动落点后，原来的原格对应不再是这一形态的准确来源，保留快照以便撤销。
      if (source.current) setConversionNote('已手动改动画布；撤销转换可回到确认前的完整工作区。');
    }
  }
  function beginReplay(selected: Performance) {
    transport.stop();
    const saved = snapshot();
    const labels = selected.source
      ? new Map(selected.source.pairs.map(pair => [pair.target, `#${pair.source}`] as [number, string]))
      : null;
    replay.current = { take: selected, index: 0, saved, labels };
    setReplaying(true); setReplayIndex(0); setReplayLabels(labels);
    transport.start();
  }

  function openConversion(): void {
    transport.stop();
    setSelection(EMPTY_SELECTION);
    setConversionNote('');
    setConversionOpen(true);
  }
  function applyConversion(payload: ConversionPayload): void {
    transport.stop();
    const saved = snapshot();
    conversionSnapshot.current = saved;
    const document = band.current.current.document;
    const next: BandDocument = {
      ...document,
      lattice: payload.targetLattice,
      rule: payload.rule,
      seed: [...payload.plan.targetGrid],
    };
    // 目标格记录每枚细胞来自哪一格原方格；重放与对照都读这张表。
    const origin = Array<LatticeOrigin | null>(payload.plan.targetGrid.length).fill(null);
    const from = latticeOf(document);
    for (const pair of payload.pairs) origin[pair.target] = { lattice: from, index: pair.source };
    band.updateDocument(next);
    band.updateGrid([...payload.plan.targetGrid], 0);
    band.setEvents([]); band.setNotes([]);
    band.restoreOrigin(origin);
    source.current = { lattice: from, pairs: payload.pairs, rule: structuredClone(payload.rule) };
    setOriginLabels(new Map(payload.pairs.map(pair => [pair.target, `#${pair.source}`])));
    setConverted(true);
    setConversionOpen(false);
    setSelection(EMPTY_SELECTION);
    setConversionNote(`已转格：${payload.plan.placed} 枚细胞落到${payload.targetLattice === 'hex' ? '六角格' : '方格'}，规则 ${payload.rule.birth.join('')}/${payload.rule.survive.join('')} 已确认。取消转换可回到确认前工作区。`);
  }
  function undoConversion(): void {
    const saved = conversionSnapshot.current;
    if (!saved) return;
    transport.stop();
    band.restore(saved);
    conversionSnapshot.current = null;
    source.current = null;
    setOriginLabels(null);
    setConverted(false);
    setConversionNote('已取消转换，工作区回到确认前的方格乐句。');
    setConversionOpen(false);
  }

  return <main>
    <header className="page-header"><div className="brand-mark" aria-hidden="true"><span/><span/><span/><span/></div><div className="brand"><span className="eyebrow">CELLULAR BAND</span><h1>细胞自动机乐队</h1></div><p>让规则生长，让变化发声。</p><span className="studio-label">演奏工作台</span></header>
    <TransportBar running={transport.running} replaying={replaying} generation={band.generation} sound={sound} busy={busy} onPlay={() => { void play(); }} onStep={() => { tick(); }} onReset={reset} onSound={() => {
      const next = !sound;
      soundRef.current = next;
      setSound(next);
      if (!next) { audible.current = false; engine.current?.stop(); }
      else { void enableSound().then(ok => { if (soundRef.current) audible.current = ok; }); }
    }}/>
    <div className="workspace">
      <GridPanel grid={band.grid} size={band.document.size} latticeKind={latticeOf(band.document)} generation={band.generation} events={band.events} disabled={replaying}
        onPaint={paint} onPattern={pattern} onConvert={openConversion} onUndoConversion={converted ? undoConversion : null} conversionNote={conversionNote}
        originLabels={replayLabels ?? originLabels ?? undefined}/>
      <aside>
        <RulesPanel rule={band.document.rule} latticeKind={latticeOf(band.document)} disabled={replaying} onChange={rule => band.updateDocument({ ...band.current.current.document, rule })}/>
        <MappingPanel voices={band.document.voices} notes={band.notes} disabled={replaying} latticeKind={latticeOf(band.document)} onChange={voices => band.updateDocument({ ...band.current.current.document, voices })}/>
      </aside>
    </div>
    <RhythmPanel rhythm={band.document.rhythm} voices={band.document.voices} generation={band.generation} disabled={replaying} onChange={rhythm => band.updateDocument({ ...band.current.current.document, rhythm })}/>
    <RecordingPanel takes={archive.takes} recording={recording} frameCount={frameCount} replaying={replaying} replayIndex={replayIndex} status={archive.status} onRecord={() => {
      if (take.current) finishRecording();
      else { take.current = createTake(band.document.size, latticeOf(band.document)); setRecording(true); setFrameCount(0); archive.setStatus(`录制中，演奏或单步以写入每一代（${latticeOf(band.document) === 'hex' ? '六角格' : '方格'}）。`); }
    }} onReplay={beginReplay} onExport={exportPerformance} onDelete={archive.remove} onImport={archive.importTake}/>
    {conversionOpen && <ConversionPanel size={band.document.size} lattice={latticeOf(band.document)} grid={band.grid} rule={band.document.rule} voices={band.document.voices}
      selection={selection} onSelection={setSelection} onCancel={() => { setConversionOpen(false); setSelection(EMPTY_SELECTION); }} onApply={applyConversion}/>}
    <footer className="page-footer"><span>出生与消亡，都是一次演奏。</span><span className="mono">BAND / JDK–047</span></footer>
  </main>;
}
