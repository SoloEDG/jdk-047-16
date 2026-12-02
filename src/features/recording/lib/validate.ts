import type { Performance } from '../../../shared/types';
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const integer = (value: unknown, low: number, high: number) => typeof value === 'number' && Number.isInteger(value) && value >= low && value <= high;
const finite = (value: unknown, low: number, high: number) => typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;
function counts(value: unknown): boolean {
  return Array.isArray(value) && value.length <= 9 && value.every(n => integer(n, 0, 8)) && new Set(value).size === value.length;
}
function latticeKind(value: unknown): value is 'square' | 'hex' {
  return value === 'square' || value === 'hex';
}
/** 来源对应允许为空；逐格对应必须单射，且原格与目标格都在 24×24 内。 */
function sourceSource(value: unknown): boolean {
  if (!object(value) || !latticeKind(value.lattice)) return false;
  if (!object(value.rule) || !counts(value.rule.birth) || !counts(value.rule.survive)) return false;
  const rule = value.rule;
  if (!object(rule) || !['wrap', 'wall'].includes(String(rule.boundary))) return false;
  if (!Array.isArray(value.pairs) || value.pairs.length > 576) return false;
  const seen = new Set<number>();
  return value.pairs.every(pair => {
    if (!object(pair)) return false;
    const source = pair.source;
    const target = pair.target;
    if (!integer(source, 0, 575) || !integer(target, 0, 575)) return false;
    if (seen.has(source as number)) return false;
    seen.add(source as number);
    return true;
  });
}
export function validatePerformance(value: unknown): asserts value is Performance {
  if (!object(value) || value.version !== 1 || value.size !== 24 || typeof value.id !== 'string' || value.id.length > 100 || !value.id || typeof value.name !== 'string' || value.name.length > 100 || typeof value.created !== 'string' || !Number.isFinite(Date.parse(value.created)) || !Array.isArray(value.frames) || value.frames.length < 1 || value.frames.length > 512) throw new Error('演出文件的版本、尺寸或帧数不受支持');
  // 旧方格演出没有 lattice 字段，补成 square 再校验；六角演出必须显式声明。
  if (value.lattice !== undefined && !latticeKind(value.lattice)) throw new Error('演出文件的格制不受支持');
  const lattice = latticeKind(value.lattice) ? value.lattice : 'square';
  if (value.source !== undefined && !sourceSource(value.source)) throw new Error('演出来源对应表不合法');
  if (lattice === 'hex' && value.source === undefined) throw new Error('六角演出必须保留来源对应表');
  if (value.source !== undefined) {
    const source = value.source as Record<string, unknown>;
    if (source.lattice === lattice) throw new Error('演出来源格制必须与演出格制不同');
  }
  for (const frame of value.frames) {
    if (!object(frame) || !integer(frame.generation, 0, Number.MAX_SAFE_INTEGER) || !Array.isArray(frame.input) || frame.input.length !== 576 || !frame.input.every(n => n === 0 || n === 1) || typeof frame.outputHash !== 'string' || !/^[a-f0-9]{8}$/.test(frame.outputHash)) throw new Error('演出包含损坏的网格或校验值');
    const rule = frame.rule;
    if (!object(rule) || !counts(rule.birth) || !counts(rule.survive) || !['wrap', 'wall'].includes(String(rule.boundary))) throw new Error('演出包含非法演化规则');
    if (lattice === 'hex' && (rule.birth as number[]).concat(rule.survive as number[]).some(n => n > 6)) throw new Error('六角演出的规则计数不得超过六');
    if (!Array.isArray(frame.voices) || frame.voices.length !== 4) throw new Error('演出必须包含四个声部');
    for (const voice of frame.voices) {
      if (!object(voice) || typeof voice.name !== 'string' || voice.name.length > 20 || !['bell', 'pluck', 'bass', 'drum'].includes(String(voice.birth)) || !['bell', 'pluck', 'bass', 'drum'].includes(String(voice.death)) || !integer(voice.root, 24, 84) || !finite(voice.gain, 0, 1) || typeof voice.muted !== 'boolean') throw new Error('演出包含非法声部');
    }
    const rhythm = frame.rhythm;
    if (!object(rhythm) || !finite(rhythm.bpm, 40, 200) || !Array.isArray(rhythm.gates) || rhythm.gates.length !== 4 || !rhythm.gates.every(row => Array.isArray(row) && row.length === 16 && row.every(n => typeof n === 'boolean'))) throw new Error('演出包含非法节奏');
  }
}
