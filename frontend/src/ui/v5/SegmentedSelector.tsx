export interface SegmentOption<V extends string = string> {
  value: V
  label: string
}

export function SegmentedSelector<V extends string = string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
}: {
  options: SegmentOption<V>[]
  value: V
  onChange: (value: V) => void
  ariaLabel: string
  className?: string
}) {
  return (
    <div
      className={`v5-segment ${className}`.trim()}
      role="tablist"
      aria-label={ariaLabel}
    >
      {options.map((opt) => {
        const selected = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={selected}
            className={`v5-segment-btn ${selected ? 'is-selected' : ''}`.trim()}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}
