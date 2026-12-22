/** Pattern ilike con % e _ e \ trattati come caratteri, non come jolly. */
export function ilikeContains(value: string): string {
  const literal = value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_')
  return `%${literal}%`
}

/**
 * Valore tra virgolette per un filtro `.or()` di PostgREST.
 * Parentesi, virgole e punti restano nel testo. `"` e `\` vengono escapati.
 */
export function postgrestQuotedIlike(value: string): string {
  const pattern = ilikeContains(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  return `"${pattern}"`
}
