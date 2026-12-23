import type { CSSProperties, ReactNode } from 'react'
import { IconCheck } from './v5Icons'

export interface VitalTileItem<K extends string = string> {
  key: K
  label: string
  value: string
  unit?: string
  icon?: ReactNode
  selectedIcon?: ReactNode
  color?: string
  iconColor?: string
  unavailable?: boolean
  ariaLabel?: string
  to?: string
  state?: unknown
}

export function VitalTileRow<K extends string = string>({
  items,
  selectedKey,
  onSelect,
  ariaLabel = 'Overnight vitals',
  className = '',
  tileHeight,
}: {
  items: VitalTileItem<K>[]
  selectedKey?: K | null
  onSelect?: (key: K) => void
  ariaLabel?: string
  className?: string
  tileHeight?: number
}) {
  return (
    <div
      className={`v5-vital-row ${className}`.trim()}
      role="group"
      aria-label={ariaLabel}
    >
      {items.map((item) => {
        const isSelected = selectedKey === item.key
        const style: CSSProperties = {
          ...(item.color ? { '--vc': item.color } : {}),
          ...(item.iconColor ? { '--vic': item.iconColor } : {}),
          ...(tileHeight ? { minHeight: `${tileHeight}px` } : {}),
        } as CSSProperties
        const computedLabel =
          item.ariaLabel ??
          `${item.label}: ${item.unavailable ? 'unavailable' : `${item.value}${item.unit ? ` ${item.unit}` : ''}`}${isSelected ? ', selected' : ''}`

        return (
          <button
            key={item.key}
            type="button"
            className={`v5-vital-tile ${isSelected ? 'is-selected' : ''} ${item.unavailable ? 'is-unavailable' : ''}`.trim()}
            style={style}
            aria-pressed={isSelected}
            aria-label={computedLabel}
            onClick={() => onSelect?.(item.key)}
            data-vital-key={item.key}
          >
            {isSelected && (
              <span className="v5-vital-tile-check" aria-hidden="true">
                <IconCheck />
              </span>
            )}
            {item.icon && (
              <span className="v5-vital-tile-icon" aria-hidden="true">
                {isSelected && item.selectedIcon ? item.selectedIcon : item.icon}
              </span>
            )}
            <span className="v5-vital-tile-label">{item.label}</span>
            <strong className="v5-vital-tile-value">
              {item.unavailable ? '—' : item.value}
            </strong>
            {item.unit && !item.unavailable && (
              <span className="v5-vital-tile-unit">{item.unit}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}
