import type { LatticeKind, Rule } from '../../../shared/types';

export function countCeiling(kind: LatticeKind): number {
  return kind === 'hex' ? 6 : 8;
}
/**
 * 六角格只有六个邻居，因此计数上限随格制变化。
 * 原规则的八邻居计数（如出生 8）在六角格上没有对应含义；
 * 编辑规则时保留这些值供界面标红提示，不在这里静默截掉。
 */
export function normalizeRule(rule: Rule, kind: LatticeKind = 'square'): Rule {
  const ceiling = countCeiling(kind);
  const unique = (values: number[]) => [...new Set(values.filter(n => Number.isInteger(n) && n >= 0 && n <= ceiling))].sort();
  return { birth: unique(rule.birth), survive: unique(rule.survive), boundary: rule.boundary };
}
export function ruleLabel(rule: Rule): string {
  return `B${rule.birth.join('')}/S${rule.survive.join('')}`;
}
export function toggleCount(rule: Rule, field: 'birth' | 'survive', count: number, kind: LatticeKind = 'square'): Rule {
  const values = rule[field];
  return normalizeRule({ ...rule, [field]: values.includes(count) ? values.filter(n => n !== count) : [...values, count] }, kind);
}
/** 迁移到新格制时，把超出上限的计数明确列出，避免默默截掉。 */
export function outOfRangeCounts(rule: Rule, kind: LatticeKind): { field: 'birth' | 'survive'; count: number }[] {
  const ceiling = countCeiling(kind);
  const result: { field: 'birth' | 'survive'; count: number }[] = [];
  for (const count of rule.birth) if (count > ceiling) result.push({ field: 'birth', count });
  for (const count of rule.survive) if (count > ceiling) result.push({ field: 'survive', count });
  return result;
}
/** 把规则里的计数换到新格制的上限内（越界值移除），只用于明确确认的场景。 */
export function convertCounts(rule: Rule, kind: LatticeKind): Rule {
  return normalizeRule(rule, kind);
}

/** 采用确认后的规则，与 convertCounts 同义，保留给界面语义。 */
export function confirmRule(rule: Rule, kind: LatticeKind): Rule {
  return normalizeRule(rule, kind);
}
