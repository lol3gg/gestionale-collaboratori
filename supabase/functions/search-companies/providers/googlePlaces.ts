import type {
  BBox,
  NormalizedPlace,
  SearchProvider,
  SearchProviderOptions,
  SearchProviderResult,
} from './types.ts'

/** Field mask economica: id, nome, posizione (+ token paginazione). */
const CHEAP_FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.location',
  'places.businessStatus',
  'nextPageToken',
].join(',')

/** Dettagli solo per place nuovi: telefono, indirizzo, sito. */
const DETAILS_FIELD_MASK = [
  'id',
  'displayName',
  'formattedAddress',
  'addressComponents',
  'nationalPhoneNumber',
  'internationalPhoneNumber',
  'websiteUri',
  'businessStatus',
].join(',')

type AddressComponent = {
  longText?: string
  shortText?: string
  types?: string[]
}

type PlacesApiPlace = {
  id?: string
  displayName?: { text?: string }
  formattedAddress?: string
  addressComponents?: AddressComponent[]
  nationalPhoneNumber?: string
  internationalPhoneNumber?: string
  websiteUri?: string
  businessStatus?: string
  location?: { latitude?: number; longitude?: number }
}

type PlacesSearchResponse = {
  places?: PlacesApiPlace[]
  nextPageToken?: string
  error?: { message?: string; status?: string; code?: number }
}

function componentByType(components: AddressComponent[] | undefined, type: string): AddressComponent | undefined {
  return components?.find((c) => c.types?.includes(type))
}

function placeId(raw: string | undefined): string {
  return (raw ?? '').replace(/^places\//, '')
}

function mapPlace(
  place: PlacesApiPlace,
  fallback: { city: string; province: string; region: string; country: string },
  opts?: { requirePhoneFields?: boolean },
): NormalizedPlace | null {
  const id = placeId(place.id)
  if (!id) return null
  if (place.businessStatus && place.businessStatus !== 'OPERATIONAL') return null

  const name = place.displayName?.text?.trim() ?? ''
  if (!name) return null

  const comps = place.addressComponents ?? []
  const locality =
    componentByType(comps, 'locality')?.longText ??
    componentByType(comps, 'postal_town')?.longText ??
    componentByType(comps, 'administrative_area_level_3')?.longText ??
    fallback.city
  const province =
    componentByType(comps, 'administrative_area_level_2')?.shortText?.toUpperCase() ??
    fallback.province
  const region =
    componentByType(comps, 'administrative_area_level_1')?.longText ?? fallback.region
  const country =
    componentByType(comps, 'country')?.shortText?.toUpperCase() ?? fallback.country

  const phone = (place.internationalPhoneNumber || place.nationalPhoneNumber || '').trim()

  return {
    google_place_id: id,
    name,
    phone,
    website: place.websiteUri?.trim() ?? '',
    address: place.formattedAddress?.trim() || null,
    city: locality || fallback.city,
    province: (province || fallback.province).slice(0, 2),
    region: region || fallback.region,
    country: country || fallback.country,
    business_status: place.businessStatus ?? 'OPERATIONAL',
  }
}

/** Lato minimo approssimativo del rettangolo in metri. */
export function approxMinSideMeters(bbox: BBox): number {
  const midLat = (bbox.swLat + bbox.neLat) / 2
  const latM = Math.abs(bbox.neLat - bbox.swLat) * 111_320
  const lngM = Math.abs(bbox.neLng - bbox.swLng) * 111_320 * Math.cos((midLat * Math.PI) / 180)
  return Math.min(latM, lngM)
}

export const MIN_CELL_SIDE_M = 300

export function splitBBoxIntoQuadrants(bbox: BBox): BBox[] {
  const midLat = (bbox.swLat + bbox.neLat) / 2
  const midLng = (bbox.swLng + bbox.neLng) / 2
  return [
    { swLat: bbox.swLat, swLng: bbox.swLng, neLat: midLat, neLng: midLng },
    { swLat: bbox.swLat, swLng: midLng, neLat: midLat, neLng: bbox.neLng },
    { swLat: midLat, swLng: bbox.swLng, neLat: bbox.neLat, neLng: midLng },
    { swLat: midLat, swLng: midLng, neLat: bbox.neLat, neLng: bbox.neLng },
  ]
}

function throwPlacesHttp(res: Response, data: PlacesSearchResponse): never {
  const msg = data.error?.message ?? `HTTP ${res.status}`
  const status = data.error?.status ?? ''
  if (res.status === 429 || status === 'RESOURCE_EXHAUSTED') {
    throw new PlacesQuotaError(`Quota Google Places esaurita: ${msg}`)
  }
  if (res.status === 403 || status === 'PERMISSION_DENIED' || /API key/i.test(msg)) {
    throw new PlacesAuthError(`Chiave Google Places non valida o senza permessi: ${msg}`)
  }
  throw new PlacesNetworkError(`Errore Google Places: ${msg}`)
}

export class GooglePlacesProvider implements SearchProvider {
  constructor(private readonly apiKey: string) {}

  async search(textQuery: string, options: SearchProviderOptions): Promise<SearchProviderResult> {
    const maxPages = options.maxPages ?? 3
    const results: NormalizedPlace[] = []
    const seen = new Set<string>()
    let pageToken: string | undefined
    let requestCount = 0
    let rawCount = 0

    for (let page = 0; page < maxPages; page++) {
      if (options.beforeRequest) await options.beforeRequest()

      const focusedQuery =
        options.ediliziaFocus && !/\bimpresa\s+edil|\bditta\s+edil|\blavori\s+edil/i.test(textQuery)
          ? `impresa edile ${textQuery}`
          : textQuery
      const body: Record<string, unknown> = {
        textQuery: focusedQuery,
        languageCode: options.languageCode,
        regionCode: options.regionCode,
        pageSize: 20,
      }
      if (pageToken) body.pageToken = pageToken
      if (options.locationRestriction) {
        body.locationRestriction = {
          rectangle: {
            low: {
              latitude: options.locationRestriction.swLat,
              longitude: options.locationRestriction.swLng,
            },
            high: {
              latitude: options.locationRestriction.neLat,
              longitude: options.locationRestriction.neLng,
            },
          },
        }
      }

      const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': this.apiKey,
          'X-Goog-FieldMask': CHEAP_FIELD_MASK,
        },
        body: JSON.stringify(body),
      })
      requestCount += 1

      const data = (await res.json()) as PlacesSearchResponse
      if (!res.ok || data.error) throwPlacesHttp(res, data)

      const pagePlaces = data.places ?? []
      rawCount += pagePlaces.length

      const hint = options.locationHint
      for (const place of pagePlaces) {
        const mapped = mapPlace(place, {
          city: hint?.city ?? '',
          province: hint?.province ?? '',
          region: hint?.region ?? '',
          country: hint?.country ?? options.regionCode,
        })
        if (!mapped) continue
        if (seen.has(mapped.google_place_id)) continue
        seen.add(mapped.google_place_id)
        results.push(mapped)
      }

      pageToken = data.nextPageToken
      if (!pageToken) break
    }

    // Saturazione sui grezzi: 3 pagine × 20 = 60
    const saturated = rawCount >= 60

    return { places: results, requestCount, saturated, rawCount }
  }

  async getPlaceDetails(
    placeIdRaw: string,
    options: {
      languageCode: string
      regionCode: string
      locationHint?: SearchProviderOptions['locationHint']
      beforeRequest?: () => Promise<void>
    },
  ): Promise<NormalizedPlace | null> {
    const id = placeId(placeIdRaw)
    if (!id) return null
    if (options.beforeRequest) await options.beforeRequest()

    const url = new URL(`https://places.googleapis.com/v1/places/${encodeURIComponent(id)}`)
    url.searchParams.set('languageCode', options.languageCode)
    url.searchParams.set('regionCode', options.regionCode)

    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'X-Goog-Api-Key': this.apiKey,
        'X-Goog-FieldMask': DETAILS_FIELD_MASK,
      },
    })

    const data = (await res.json()) as PlacesApiPlace & { error?: PlacesSearchResponse['error'] }
    if (!res.ok || data.error) {
      throwPlacesHttp(res, { error: data.error })
    }

    const hint = options.locationHint
    return mapPlace(data, {
      city: hint?.city ?? '',
      province: hint?.province ?? '',
      region: hint?.region ?? '',
      country: hint?.country ?? options.regionCode,
    })
  }
}

export class PlacesQuotaError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PlacesQuotaError'
  }
}

export class PlacesAuthError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PlacesAuthError'
  }
}

export class PlacesNetworkError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PlacesNetworkError'
  }
}
