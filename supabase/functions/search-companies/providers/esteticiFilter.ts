/**
 * Filtra i risultati Places del settore centri estetici.
 * Tiene centri estetici, istituti di bellezza, estetiste e nail/beauty.
 * Scarta palestre, hotel, studi medici, parrucchieri, yoga e negozi.
 * Un nome proprio senza categoria resta: spesso è un'estetista.
 */

const BEAUTY =
  /(estetic|estetist|estetik|aesthetic|aesthetica|beauty|bellezza|bellessere|\bnails?\b|unghie|visag|abbronz|solarium|epilaser|epilaz|dermopigment|\bpmu\b)/i

/** Sempre fuori, anche se nel nome compare «estetica». */
const HARD_BLOCK =
  /\b(chirurg\w*|dentist\w*|farmaci\w*|parafarmac\w*|ottic\w*|podolog\w*|fisioterap\w*|riabilit\w*|chiropratic\w*|chirofisica|poliambulator\w*|ospedale|centro\s+medico|centro\s+dent\w*|massofisio\w*|idrofisio\w*|terapia\s+manuale|medicina\s+manuale|medicazione|dottoressa|dott\.?\b|fornitur\w*)\b/i

const BLOCK =
  /\b(palestra|fitness|gym|padel|piscin\w*|sportiv\w*|atletic\w*|hotel|agriturismo|b&b|relais|resort|locanda|country\s*house|ristorante|osteria|yoga|ashram|ayurveda|olistic\w*|massagg\w*|shiatsu|tuina|naturopat\w*|parrucch\w*|barbiere|hair|forbice|acqua\s*&\s*sapone|clinica\s+del\s+sale|residenza\s+protetta|tenuta|ecolodge|wellness|spa|borgo|castello|conventino|fattoria|ospitalit\w*|discoteca|night\s*club|club|sanitari\w*|ortoped\w*|ambulator\w*|kinesi\w*|kinefit|rieducazione|fisio\w*|academy|kosgroup|gruppoatena|a\s+tavola|frescheria|villa|recupero\s+funzionale|centro\s+salute|salute)\b/i

export function isCentroEstetico(name: string, website = ''): boolean {
  const hay = `${name} ${website}`.trim()
  if (!hay) return false
  if (HARD_BLOCK.test(hay)) return false
  if (BEAUTY.test(hay)) return true
  if (BLOCK.test(hay)) return false
  return true
}

export function filterEsteticiPlaces<T extends { name: string; website?: string }>(places: T[]): T[] {
  return places.filter((place) => isCentroEstetico(place.name, place.website ?? ''))
}
