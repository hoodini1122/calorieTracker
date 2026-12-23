/**
 * Format a UTC ISO timestamp in the user's local timezone.
 * Same day as `referenceDateIso` (default: local today) shows HH:MM only.
 * Older/other days include the short date so stale readings are never relabelled as today.
 */
export function formatLocalTimestamp(iso: string | null | undefined, referenceDateIso?: string): string {
  if (!iso) return '—'
  const dt = new Date(iso)
  if (!Number.isFinite(dt.getTime())) return '—'

  const pad = (n: number) => String(n).padStart(2, '0')
  const localY = dt.getFullYear()
  const localM = dt.getMonth() + 1
  const localD = dt.getDate()
  const localIso = `${localY}-${pad(localM)}-${pad(localD)}`
  const hhmm = `${pad(dt.getHours())}:${pad(dt.getMinutes())}`

  const today = (() => {
    if (referenceDateIso) return referenceDateIso
    const now = new Date()
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  })()

  if (localIso === today) return hhmm

  const datePart = dt.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
  })
  return `${datePart} ${hhmm}`
}

export function formatSyncLabel(
  syncRows: Array<{ recordType: string; lastBatchAt: string }> | undefined,
  recordType: string,
  referenceDateIso?: string,
): string | null {
  if (!syncRows) return null
  const row = syncRows.find((r) => r.recordType === recordType)
  if (!row?.lastBatchAt) return null
  return `Last synced ${formatLocalTimestamp(row.lastBatchAt, referenceDateIso)}`
}
