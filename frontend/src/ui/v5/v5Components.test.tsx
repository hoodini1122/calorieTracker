import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import {
  DateControl,
  FixedPrimaryAction,
  ListGroup,
  ListRow,
  ProgressBar,
  SegmentedSelector,
  V5MetricCard,
  VitalTileRow,
} from './index'

describe('v5 shared components', () => {
  it('DateControl shifts dates and respects maxDate', () => {
    const onChange = vi.fn()
    render(<DateControl date="2026-12-22" todayIso="2026-12-22" maxDate="2026-12-22" onChange={onChange} />)

    expect(screen.getByText('Today, 22 Dec')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Previous day' }))
    expect(onChange).toHaveBeenCalledWith('2026-12-21')
  })

  it('V5MetricCard renders reading, unit, progress bar and click action', () => {
    const onClick = vi.fn()
    render(
      <V5MetricCard
        label="Sleep"
        value="7h 42m"
        unit="asleep"
        progress={462}
        progressMax={480}
        onClick={onClick}
      />,
    )

    expect(screen.getByText('7h 42m')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Sleep' })).toHaveAttribute('aria-valuetext', '96.25%')
    fireEvent.click(screen.getByRole('button', { name: /Sleep/ }))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('VitalTileRow keeps all five tiles selectable and reflects selected state', () => {
    const onSelect = vi.fn()
    const items = [
      { key: 'hr', label: 'Heart', value: '54', unit: 'bpm' },
      { key: 'spo2', label: 'SpO₂', value: '97', unit: '%' },
      { key: 'hrv', label: 'HRV', value: '64', unit: 'ms' },
      { key: 'resp', label: 'Resp.', value: '13.6', unit: 'br/min' },
      { key: 'temp', label: 'Temp.', value: '36.3', unit: '°C' },
    ]
    render(<VitalTileRow items={items} selectedKey="hrv" onSelect={onSelect} />)

    const hrvTile = screen.getByRole('button', { name: /HRV: 64 ms, selected/i })
    expect(hrvTile).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: /Heart: 54 bpm/i }))
    expect(onSelect).toHaveBeenCalledWith('hr')
  })

  it('SegmentedSelector switches active tab', () => {
    const onChange = vi.fn()
    render(
      <SegmentedSelector
        ariaLabel="Mode"
        value="latest"
        onChange={onChange}
        options={[
          { value: 'latest', label: 'Latest' },
          { value: 'overnight', label: 'Overnight' },
        ]}
      />,
    )

    expect(screen.getByRole('tab', { name: 'Latest' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(screen.getByRole('tab', { name: 'Overnight' }))
    expect(onChange).toHaveBeenCalledWith('overnight')
  })

  it('ProgressBar renders exact percentage and previous-week marker', () => {
    render(
      <ProgressBar
        label="Light sleep"
        value={266}
        max={478}
        markerValue={250}
        markerLabel="7-day avg"
      />,
    )

    const bar = screen.getByRole('progressbar', { name: 'Light sleep' })
    expect(bar).toHaveAttribute('aria-valuenow', '266')
    expect(screen.getByTestId('progress-marker')).toHaveAttribute('title', '7-day avg')
  })

  it('ListRow renders static, button, and link variants inside ListGroup', () => {
    const onClick = vi.fn()
    render(
      <MemoryRouter>
        <ListGroup>
          <ListRow title="Static row" subtitle="Details" trailing="12" />
          <ListRow title="Action row" onClick={onClick} chevron />
          <ListRow title="Link row" to="/health/sleep" chevron />
        </ListGroup>
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: /Action row/ }))
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('link', { name: /Link row/ })).toHaveAttribute('href', '/health/sleep')
  })

  it('FixedPrimaryAction triggers handler and supports loading/disabled state', () => {
    const onClick = vi.fn()
    const { rerender } = render(
      <FixedPrimaryAction label="Save plan" tone="training" onClick={onClick} />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }))
    expect(onClick).toHaveBeenCalledTimes(1)

    rerender(<FixedPrimaryAction label="Save plan" tone="training" loading onClick={onClick} />)
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
  })
})
