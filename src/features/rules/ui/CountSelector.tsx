interface Props {
  label: string;
  ceiling: number;
  values: number[];
  disabled: boolean;
  onToggle: (count: number) => void;
}
export function CountSelector({ label, ceiling, values, disabled, onToggle }: Props) {
  return <fieldset className="count-field" disabled={disabled}>
    <legend>{label} <span className="count-ceiling">0–{ceiling}</span></legend>
    <div className="count-buttons">{Array.from({ length: ceiling + 1 }, (_, count) =>
      <button key={count} aria-label={`${label} ${count}`} aria-pressed={values.includes(count)} className={values.includes(count) ? 'selected' : ''} onClick={() => onToggle(count)}>{count}</button>
    )}</div>
  </fieldset>;
}
