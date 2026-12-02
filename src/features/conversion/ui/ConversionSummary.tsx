import type { ConversionPlan } from '../lib/solver';
import type { RehearsalFrame } from '../lib/rehearse';

interface Props { plan: ConversionPlan; rehearsal: RehearsalFrame[] | null }
export function ConversionSummary({ plan, rehearsal }: Props) {
  const pairOk = plan.checks.filter(check => check.adjacent).length;
  return <section className="conversion-block summary">
    <h3>转换方案</h3>
    <dl className="summary-grid">
      <dt>存活原格</dt><dd className="mono">{plan.alive}</dd>
      <dt>已落位</dt><dd className="mono">{plan.placed}</dd>
      <dt>锁点</dt><dd className="mono">{plan.locks.length}</dd>
      <dt>相邻对</dt><dd className="mono">{pairOk}/{plan.checks.length}{plan.checks.length > 0 && pairOk !== plan.checks.length ? ' ✗' : ''}</dd>
      <dt>总位移</dt><dd className="mono">{plan.totalShift.toFixed(1)} 格</dd>
      <dt>平均位移</dt><dd className="mono">{plan.averageShift.toFixed(2)} 格</dd>
      <dt>逐格吸附对照</dt><dd className="mono">{plan.snapShift.toFixed(1)} 格 · 撞格 {plan.snapCollisions}</dd>
    </dl>
    {plan.violations.length > 0 && <ul className="violations" role="alert">
      {plan.violations.slice(0, 4).map((violation, index) => <li key={index}>{violation}</li>)}
    </ul>}
    {plan.checks.some(check => !check.adjacent) && <p className="hint">红色相邻对表示两格在目标格制上不共享边。</p>}
    {rehearsal && <p className="hint">排演：{rehearsal.length} 代已按两边真实事件生成，应用后可再次比较。</p>}
  </section>;
}
