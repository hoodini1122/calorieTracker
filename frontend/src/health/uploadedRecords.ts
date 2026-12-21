import type { HcUpsert } from '../platform/healthConnect'

/**
 * Records this app uploaded, per type, with the lastModified it sent for each. A resync removes only ids in
 * this map that Health Connect no longer reports for the window. It names each one with the lastModified
 * recorded here, so the server acts only on the row this app wrote. Entries older than the backfill window
 * are pruned on every pass, so the map is bounded by one window of records.
 */
export interface UploadedRecord {
  lastModified: string
  start: string
}
export type UploadedMap = Record<string, UploadedRecord>

/** The map after these upserts were accepted. A later upsert of the same id replaces the entry. */
export function recordUploads(map: UploadedMap, upserts: HcUpsert[]): UploadedMap {
  const next: UploadedMap = { ...map }
  for (const u of upserts) next[u.id] = { lastModified: u.lastModified, start: u.start }
  return next
}

/** The map after these deletions were accepted: a deleted record is no longer this app's to sweep. */
export function removeEntries(map: UploadedMap, ids: string[]): UploadedMap {
  const next: UploadedMap = { ...map }
  for (const id of ids) delete next[id]
  return next
}

/** Drops entries that start before the cutoff. Returns the kept map and how many were dropped. */
export function pruneUploads(map: UploadedMap, cutoffMs: number): { map: UploadedMap; pruned: number } {
  const next: UploadedMap = {}
  let pruned = 0
  for (const [id, entry] of Object.entries(map)) {
    if (Date.parse(entry.start) < cutoffMs) pruned += 1
    else next[id] = entry
  }
  return { map: next, pruned }
}

/**
 * Uploaded records that start inside [fromIso, toIso] and that the window did not report, oldest first.
 * These are the only ids a resync may remove.
 */
export function staleEntries(
  map: UploadedMap,
  fromIso: string,
  toIso: string,
  seen: ReadonlySet<string>,
): Array<{ id: string; lastModified: string }> {
  const from = Date.parse(fromIso)
  const to = Date.parse(toIso)
  return Object.entries(map)
    .filter(([id, entry]) => {
      const start = Date.parse(entry.start)
      return start >= from && start <= to && !seen.has(id)
    })
    .sort((a, b) => Date.parse(a[1].start) - Date.parse(b[1].start))
    .map(([id, entry]) => ({ id, lastModified: entry.lastModified }))
}
