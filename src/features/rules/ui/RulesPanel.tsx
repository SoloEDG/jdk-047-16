import type { LatticeKind, Rule } from '../../../shared/types';
import { rulePresets } from '../model/presets';
import { countCeiling, outOfRangeCounts, ruleLabel, toggleCount } from '../lib/rule';
import { CountSelector } from './CountSelector';

interface Props { rule: Rule; latticeKind: LatticeKind; disabled: boolean; onChange: (rule: Rule) => void }
export function RulesPanel({ rule, latticeKind, disabled, onChange }: Props) {
  const ceiling = countCeiling(latticeKind);
  const outOfRange = outOfRangeCounts(rule, latticeKind);
  return <section className="panel rules-panel" aria-label="规则编辑">
    <div className="section-heading"><h2>规则编辑</h2><span className="mono rule-code">{ruleLabel(rule)}</span></div>
    <p className="hint rule-note">{latticeKind === 'hex' ? '六角格六个邻居，计数 0–6；超出范围的计数不会生效。' : '方格八个邻居，计数 0–8。'}</p>
    {outOfRange.length > 0 && <p className="rule-warning" role="alert">
      {outOfRange.map(({ field, count }) => `${field === 'birth' ? '出生' : '存活'}计数 ${count}`).join('、')} 超出{latticeKind === 'hex' ? '六角格' : '方格'}的邻居上限，不会生效。请重新指定，而不是让它被悄悄忽略。
      <div className="rule-warning-actions">
        <button onClick={() => onChange({ ...rule, birth: rule.birth.filter(n => n <= ceiling), survive: rule.survive.filter(n => n <= ceiling) })}>移出越界计数</button>
        <button onClick={() => onChange({ birth: [2, 3], survive: [3], boundary: rule.boundary })}>改用 B23/S3</button>
      </div>
    </p>}
    <div className="preset-row">{rulePresets.map(preset => <button key={preset.name} disabled={disabled} className={ruleLabel(preset.rule) === ruleLabel(rule) ? 'active' : ''} onClick={() => onChange({ ...preset.rule, boundary: rule.boundary })}>{preset.name}</button>)}</div>
    <CountSelector label="出生 · 相邻存活数" ceiling={ceiling} values={rule.birth.filter(count => count <= ceiling)} disabled={disabled} onToggle={n => onChange(toggleCount(rule, 'birth', n, latticeKind))} />
    <CountSelector label="存活 · 相邻存活数" ceiling={ceiling} values={rule.survive.filter(count => count <= ceiling)} disabled={disabled} onToggle={n => onChange(toggleCount(rule, 'survive', n, latticeKind))} />
    <label className="inline-label">边界<select aria-label="边界" disabled={disabled} value={rule.boundary} onChange={e => onChange({ ...rule, boundary: e.target.value as Rule['boundary'] })}><option value="wrap">环绕相接</option><option value="wall">边缘外全为空</option></select></label>
  </section>;
}
