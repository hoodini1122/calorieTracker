import { useMemo } from 'react'
import frontSvgRaw from '../../assets/training/muscles/front.svg?raw'
import backSvgRaw from '../../assets/training/muscles/back.svg?raw'
import { useTheme } from '../../theme/theme'

function colorizeSvg(
  raw: string,
  fillForMuscle: (key: string) => string | null,
  strokeColor: string,
  baseColor: string,
  headColor: string,
  unselectedMuscleColor: string | null,
): string {
  const parser = new DOMParser()
  const doc = parser.parseFromString(raw, 'image/svg+xml')
  const svg = doc.querySelector('svg')
  if (!svg) return raw
  svg.setAttribute('class', 'v5-muscle-map-svg')
  svg.setAttribute('aria-hidden', 'true')
  const group = svg.querySelector('g')
  if (group) group.setAttribute('stroke', strokeColor)

  svg.querySelectorAll('path').forEach((path) => {
    const key = path.getAttribute('data-muscle')
    const origFill = (path.getAttribute('fill') || '').toLowerCase()
    if (!key) {
      if (origFill === '#d9dcde') {
        path.setAttribute('fill', baseColor)
      } else if (origFill === '#d3d6d9') {
        path.setAttribute('fill', headColor)
      }
      return
    }
    if (key === 'base') {
      path.setAttribute('fill', baseColor)
      return
    }
    const custom = fillForMuscle(key)
    if (custom) {
      path.setAttribute('fill', custom)
      path.setAttribute('data-highlighted', 'true')
    } else if (unselectedMuscleColor) {
      path.setAttribute('fill', unselectedMuscleColor)
    }
  })
  return svg.outerHTML
}

export function MuscleMap({
  primaryKeys = [],
  secondaryKeys = [],
  heatByKey,
  legend,
  showLegend = false,
  ariaLabel = 'Muscle diagram front and back',
}: {
  primaryKeys?: string[]
  secondaryKeys?: string[]
  heatByKey?: Record<string, 0 | 1 | 2 | 3>
  legend?: React.ReactNode
  showLegend?: boolean
  ariaLabel?: string
}) {
  const { theme } = useTheme()
  const isDark = theme === 'dark'

  const primaryColor = isDark ? '#FF7043' : '#FF5725'
  const secondaryColor = isDark ? '#FFC09B' : '#FFAD82'
  const baseColor = isDark ? '#49505D' : '#D9DCDE'
  const headColor = isDark ? '#818996' : '#D3D6D9'
  const unselectedMuscleColor = isDark ? '#777F8C' : null
  const strokeColor = isDark ? '#24272E' : '#FFFFFF'
  const bandColors: Record<0 | 1 | 2 | 3, string> = isDark
    ? { 0: '#777F8C', 1: '#FFDBC1', 2: '#FF9B60', 3: '#FF612B' }
    : { 0: '#D9DCDE', 1: '#FFD0B5', 2: '#FF9355', 3: '#F9501C' }

  const primarySet = useMemo(() => new Set(primaryKeys), [primaryKeys])
  const secondarySet = useMemo(() => new Set(secondaryKeys), [secondaryKeys])

  const resolveFill = (key: string): string | null => {
    if (heatByKey) {
      const band = heatByKey[key] ?? 0
      return band === 0 ? null : bandColors[band]
    }
    if (primarySet.has(key)) return primaryColor
    if (secondarySet.has(key)) return secondaryColor
    return null
  }

  const frontHtml = useMemo(
    () => colorizeSvg(frontSvgRaw, resolveFill, strokeColor, baseColor, headColor, unselectedMuscleColor),
    [primaryKeys.join(','), secondaryKeys.join(','), JSON.stringify(heatByKey), isDark],
  )
  const backHtml = useMemo(
    () => colorizeSvg(backSvgRaw, resolveFill, strokeColor, baseColor, headColor, unselectedMuscleColor),
    [primaryKeys.join(','), secondaryKeys.join(','), JSON.stringify(heatByKey), isDark],
  )

  return (
    <div role="img" aria-label={ariaLabel} data-testid="muscle-map">
      <div className="v5-muscle-map-pair">
        <div data-testid="muscle-map-front" dangerouslySetInnerHTML={{ __html: frontHtml }} />
        <div data-testid="muscle-map-back" dangerouslySetInnerHTML={{ __html: backHtml }} />
      </div>
      {legend ? (
        <div className="v5-muscle-legend">{legend}</div>
      ) : showLegend && !heatByKey && (primaryKeys.length > 0 || secondaryKeys.length > 0) ? (
        <div className="v5-muscle-legend">
          {primaryKeys.length > 0 && (
            <span>
              <span className="v5-muscle-swatch" style={{ background: primaryColor }} />
              Primary
            </span>
          )}
          {secondaryKeys.length > 0 && (
            <span>
              <span className="v5-muscle-swatch" style={{ background: secondaryColor }} />
              Secondary
            </span>
          )}
        </div>
      ) : null}
    </div>
  )
}
