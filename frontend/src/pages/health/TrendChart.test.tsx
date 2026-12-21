import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { TrendChart } from './TrendChart'

describe('TrendChart gaps', () => {
  it('a null point breaks the line, so a gap is drawn as a gap', () => {
    const { container } = render(
      <TrendChart
        label="Steps"
        unit="steps"
        points={[
          { label: 'a', value: 1 },
          { label: 'b', value: 2 },
          { label: 'c', value: null },
          { label: 'd', value: 3 },
        ]}
      />,
    )
    expect(container.querySelectorAll('polyline')).toHaveLength(1)
    expect(container.querySelectorAll('circle')).toHaveLength(1)
  })

  it('lists a gap as "No data" and a zero as 0, never as the other', () => {
    render(
      <TrendChart
        label="Steps"
        unit="steps"
        points={[
          { label: '2026-12-14', value: null },
          { label: '2026-12-21', value: 0 },
        ]}
      />,
    )
    const list = screen.getByRole('list', { name: 'Steps values' })
    expect(list).toHaveTextContent('2026-12-14: No data')
    expect(list).toHaveTextContent('2026-12-21: 0 steps')
  })
})
