/**
 * Filtra i risultati Places: solo imprese edili / costruzioni.
 * Esclude ferramenta, arredo, immobiliare, studi tecnici, negozi, ecc.
 */

const BLOCK =
  /\b(ferramenta|ferrament[ae]|arredo|arredament|mobilific|fare\s*casa|immobiliare|agenzia\s*immobiliare|millstore|zincatur|go[\s-]?plast|infissi|serrament(?!.*edil)|studio\s*tecnico|\bing\.?\b|geometr[ae]|notaio|commercialista|scuola\s*edile|audio|suono|caminett|metalli\b|carpenteria\s*metallic|procommerciale|farmacia|ristorant|pizzer|bar\b|hotel|b&b|supermercat|abbigliamento|ottica|parrucch|estetist|dentista|meccanic|gommist|autonoleggi|concessionari)/i

/** Segnali positivi nel nome (impresa che fa lavori edili). */
const ALLOW =
  /\b(edile|edilizia|edili|costruzion|ristruttur|restauri?|impresa\s+edil|ditta\s+edil|lavori\s+edil|murator|impresa\s+di\s+costru|general\s+contractor|cappott|impermeabilizz|demolizion|scavi\b|intonac)/i

export function isEdiliziaCompany(name: string, website = ''): boolean {
  const hay = `${name} ${website}`.trim()
  if (!hay) return false
  if (BLOCK.test(hay)) return false
  // Se il nome è chiaramente edile → ok
  if (ALLOW.test(hay)) return true
  // Senza segnale positivo e senza blocco: scarta (evita negozi generici)
  return false
}

export function filterEdiliziaPlaces<T extends { name: string; website?: string }>(places: T[]): T[] {
  return places.filter((p) => isEdiliziaCompany(p.name, p.website ?? ''))
}
