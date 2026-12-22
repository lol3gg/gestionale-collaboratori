export type SearchResultPage<T extends { id: string }> = {
  rows: T[]
  total: number
}

/** Unisce le pagine già caricate. Se lo stesso id compare due volte, resta la copia più recente. */
export function mergeSearchResultPages<T extends { id: string }>(
  pages: Array<SearchResultPage<T>>,
): { rows: T[]; total: number } {
  const seen = new Map<string, number>()
  const rows: T[] = []
  for (const page of pages) {
    for (const row of page.rows) {
      const index = seen.get(row.id)
      if (index === undefined) {
        seen.set(row.id, rows.length)
        rows.push(row)
      } else {
        rows[index] = row
      }
    }
  }
  const total = pages.length > 0 ? pages[pages.length - 1].total : 0
  return { rows, total }
}

/** Offset della pagina successiva. `undefined` quando non c’è altro da caricare. */
export function nextSearchResultsOffset(
  pages: Array<{ rows: unknown[]; total: number }>,
): number | undefined {
  if (pages.length === 0) return undefined
  const loaded = pages.reduce((sum, page) => sum + page.rows.length, 0)
  const last = pages[pages.length - 1]
  if (last.rows.length === 0 || loaded >= last.total) return undefined
  return loaded
}
