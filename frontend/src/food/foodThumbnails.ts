/**
 * Returns the catalogue imageUrl when provided by the backend (or preview
 * harness). Production never bundles mockup food images; absent media renders
 * a clean utensils placeholder icon.
 */
export function resolveFoodThumbnail(
  _name: string | null | undefined,
  imageUrl?: string | null,
): string | null {
  return imageUrl || null
}
