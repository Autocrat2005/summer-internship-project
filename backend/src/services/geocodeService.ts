import { findSavedPlace, toLocation } from '../data/places.js'
import { ApiError } from '../middleware/errors.js'
import type { LocationResult } from '../types/report.js'
import { parseCoordinates, roundCoordinate } from '../utils/geo.js'
import { fetchJson } from '../utils/http.js'

type OpenMeteoGeocodeResponse = {
  results?: {
    name: string
    latitude: number
    longitude: number
    elevation?: number
    country?: string
    admin1?: string
  }[]
}

type NominatimResult = {
  lat: string
  lon: string
  name?: string
  display_name?: string
  address?: {
    state?: string
    country?: string
  }
}

export async function geocodeLocation(query: string): Promise<LocationResult> {
  const trimmed = query.trim()

  if (!trimmed) {
    throw new ApiError(400, 'Location query is required')
  }

  const parsedCoordinates = parseCoordinates(trimmed)

  if (parsedCoordinates) {
    return {
      name: `AOI ${roundCoordinate(parsedCoordinates.latitude)}, ${roundCoordinate(parsedCoordinates.longitude)}`,
      latitude: roundCoordinate(parsedCoordinates.latitude),
      longitude: roundCoordinate(parsedCoordinates.longitude),
      source: 'coordinates',
    }
  }

  const saved = findSavedPlace(trimmed)
  if (saved) return toLocation(saved)

  // Open-Meteo first; if it is rate-limited or down, OpenStreetMap's Nominatim.
  let openMeteoFailed = false
  try {
    const found = await searchOpenMeteo(trimmed)
    if (found) return found
  } catch {
    openMeteoFailed = true
  }

  try {
    const found = await searchNominatim(trimmed)
    if (found) return found
  } catch (error) {
    if (openMeteoFailed) {
      throw new ApiError(502, 'Place search is unavailable right now (Open-Meteo and Nominatim both failed)')
    }
    throw error
  }

  throw new ApiError(404, `No place found for "${trimmed}"`)
}

async function searchOpenMeteo(name: string): Promise<LocationResult | null> {
  const params = new URLSearchParams({ name, count: '1', language: 'en', format: 'json' })
  const data = await fetchJson<OpenMeteoGeocodeResponse>(
    `https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`,
    { timeoutMs: 7000 },
  )
  const result = data.results?.[0]
  if (!result) return null

  return {
    name: result.name,
    latitude: roundCoordinate(result.latitude),
    longitude: roundCoordinate(result.longitude),
    country: result.country,
    adminRegion: result.admin1,
    elevation: typeof result.elevation === 'number' ? Math.round(result.elevation) : undefined,
    source: 'open-meteo',
    raw: result,
  }
}

async function searchNominatim(name: string): Promise<LocationResult | null> {
  const params = new URLSearchParams({ q: name, format: 'jsonv2', limit: '1', addressdetails: '1' })
  const data = await fetchJson<NominatimResult[]>(
    `https://nominatim.openstreetmap.org/search?${params.toString()}`,
    { timeoutMs: 7000 },
  )
  const result = data[0]
  if (!result) return null

  return {
    name: result.name || result.display_name?.split(',')[0] || name,
    latitude: roundCoordinate(Number(result.lat)),
    longitude: roundCoordinate(Number(result.lon)),
    country: result.address?.country,
    adminRegion: result.address?.state,
    source: 'nominatim',
    raw: result,
  }
}
