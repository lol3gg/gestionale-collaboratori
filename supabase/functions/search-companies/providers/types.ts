export type NormalizedPlace = {
  google_place_id: string
  name: string
  phone: string
  website: string
  address: string | null
  city: string
  province: string
  region: string
  country: string
  business_status: string | null
}

export type BBox = {
  swLat: number
  swLng: number
  neLat: number
  neLng: number
}

export type SearchProviderOptions = {
  languageCode: string
  regionCode: string
  maxPages?: number
  /** Restrictione rettangolare Places API (New). */
  locationRestriction?: BBox
  locationHint?: {
    city: string
    province: string
    region: string
    country: string
  }
  /** Chiamato prima di ogni richiesta HTTP reale a Google (inclusa paginazione). */
  beforeRequest?: () => Promise<void>
  /** Solo il settore edilizia: la query testuale resta orientata all'impresa edile. */
  ediliziaFocus?: boolean
}

export type SearchProviderResult = {
  /** Place mappati (chiusi/senza id già scartati). */
  places: NormalizedPlace[]
  requestCount: number
  /** true se risultati GREZZI >= 60 (3 pagine × 20), prima di filtri. */
  saturated: boolean
  /** Conteggio grezzo Places API (prima di scartare chiusi/senza id). */
  rawCount: number
}

export interface SearchProvider {
  search(textQuery: string, options: SearchProviderOptions): Promise<SearchProviderResult>
  getPlaceDetails(
    placeId: string,
    options: {
      languageCode: string
      regionCode: string
      locationHint?: SearchProviderOptions['locationHint']
      beforeRequest?: () => Promise<void>
    },
  ): Promise<NormalizedPlace | null>
}
