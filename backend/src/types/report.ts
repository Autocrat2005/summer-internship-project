export type Coordinates = {
  latitude: number
  longitude: number
}

export type LocationResult = Coordinates & {
  name: string
  country?: string
  adminRegion?: string
  // Height above sea level in metres, when the geocoder or our saved data knows it.
  elevation?: number
  source: 'coordinates' | 'open-meteo' | 'nominatim' | 'seed' | 'user'
  raw?: unknown
}

export type SatelliteSceneResult = {
  provider: string
  collection: string
  sceneId?: string
  acquisitionDate?: string
  cloudCover?: number
  previewUrl?: string
}

export type SatelliteResult = {
  source: string
  // The day the NASA GIBS daily image is from (yesterday, UTC, so the swath is complete).
  imageDate: string
  gibs: {
    service: string
    layer: string
    projection: string
    tileMatrixSet: string
    // WMTS template in web-map projection (EPSG:3857) for Leaflet and other slippy maps.
    tileTemplate: string
    // Single WMS GetMap image of a 0.36 degree box around the point (EPSG:4326, lat-first bbox).
    previewUrl: string
  }
  scenes: SatelliteSceneResult[]
}

export type ClimateHistoryPoint = {
  label: string
  // Long-term monthly mean, degrees C
  temperature: number | null
  // Long-term monthly total, mm
  rainfall: number | null
  // Long-term monthly mean relative humidity, %
  humidity: number | null
}

export type ClimateNormals = {
  source: string
  annualRainfall: number
  annualMeanTemperature: number
  month: string
  monthTemperature: number
  monthRainfall: number
  monthHumidity: number | null
}

export type ClimateResult = {
  source: string
  // Current conditions. Any of these can be null when no weather service answered.
  currentSource: string | null
  observedAt: string | null
  temperature: number | null
  humidity: number | null
  // Precipitation in the last hour, mm
  precipitation: number | null
  pressure: number | null
  windSpeed: number | null
  // Long-term averages used by the land and crop rules
  normals: ClimateNormals
  // Current temperature minus this month's normal, degrees C
  anomaly: number | null
  history: ClimateHistoryPoint[]
  raw?: unknown
}

export type ClassificationResult = {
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

export type CropRecommendationResult = {
  cropName: string
  season: string
  score: number
  suitable: boolean
  reasons: string[]
}

export type FarmingResult = {
  source: string
  suitable: boolean
  score: number
  month: string
  recommendations: CropRecommendationResult[]
  reasons: string[]
}

export type DisasterResult = {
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

export type ReportWarnings = {
  service: string
  message: string
}[]

export type DashboardReport = {
  generatedAt: string
  query: string
  location: LocationResult
  satellite: SatelliteResult
  classification: ClassificationResult
  climate: ClimateResult
  farming: FarmingResult
  disasters: DisasterResult[]
  explanation: {
    summary: string
    farming: string
    disaster: string
  }
  warnings: ReportWarnings
  cached: boolean
}
