export type LocationResult = {
  name: string
  latitude: number
  longitude: number
  country?: string
  adminRegion?: string
  elevation?: number
  source: string
}

export type SatelliteScene = {
  provider: string
  collection: string
  sceneId?: string
  acquisitionDate?: string
  cloudCover?: number
  previewUrl?: string
}

export type ClimateHistoryPoint = {
  label: string
  temperature: number | null
  rainfall: number | null
  humidity: number | null
}

export type Disaster = {
  name: string
  type: string
  year?: number
  severity: 'Low' | 'Medium' | 'High'
  reason: string
  source: string
  latitude?: number
  longitude?: number
  distanceKm?: number
}

export type Crop = {
  cropName: string
  season: string
  score: number
  suitable: boolean
  reasons: string[]
}

export type DashboardReport = {
  generatedAt: string
  query: string
  location: LocationResult
  satellite: {
    source: string
    imageDate: string
    gibs: {
      service: string
      layer: string
      projection: string
      tileMatrixSet: string
      tileTemplate: string
      previewUrl: string
    }
    scenes: SatelliteScene[]
  }
  classification: {
    source: string
    landCoverCode: number
    landCoverLabel: string
    regionType: string
    urbanRural: string
    elevationMeters: number | null
    confidence: number
    ndviProxy: number
    explanation: string
  }
  climate: {
    source: string
    currentSource: string | null
    observedAt: string | null
    temperature: number | null
    humidity: number | null
    precipitation: number | null
    pressure: number | null
    windSpeed: number | null
    normals: {
      source: string
      annualRainfall: number
      annualMeanTemperature: number
      month: string
      monthTemperature: number
      monthRainfall: number
      monthHumidity: number | null
    }
    anomaly: number | null
    history: ClimateHistoryPoint[]
  }
  farming: {
    source: string
    suitable: boolean
    score: number
    month: string
    recommendations: Crop[]
    reasons: string[]
  }
  disasters: Disaster[]
  explanation: {
    summary: string
    farming: string
    disaster: string
  }
  warnings: { service: string; message: string }[]
  cached: boolean
}

// Same origin by default: Vercel serves the API under /api, and `npm run dev` proxies it.
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api'

export async function getReport(query: string, signal?: AbortSignal) {
  return request<DashboardReport>(`/report?query=${encodeURIComponent(query)}`, signal)
}

async function request<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, { signal })

  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw new Error(payload?.error ?? `Request failed with HTTP ${response.status}`)
  }

  return (await response.json()) as T
}
