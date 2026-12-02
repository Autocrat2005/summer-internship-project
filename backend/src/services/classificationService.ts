import { getLandCoverLabel } from '../data/landCover.js'
import { prisma, safeDb } from '../db/prisma.js'
import type { ClassificationResult, ClimateResult, Coordinates, LocationResult } from '../types/report.js'
import { fetchJson } from '../utils/http.js'

type ElevationResponse = {
  elevation?: number[]
}

// Shortcut for the MVP: big Indian cities are treated as built-up by name, because the
// climate-based rules below can't tell a city from the farmland around it.
const KNOWN_CITIES = [
  'delhi', 'mumbai', 'kolkata', 'chennai', 'bengaluru', 'bangalore', 'hyderabad', 'pune',
  'ahmedabad', 'surat', 'jaipur', 'lucknow', 'kanpur', 'nagpur', 'indore', 'bhopal', 'patna',
  'chandigarh', 'gurugram', 'gurgaon', 'noida', 'ghaziabad', 'faridabad', 'ludhiana',
]

export async function classifyLocation(
  location: LocationResult,
  climate: ClimateResult,
): Promise<ClassificationResult> {
  const elevationMeters = location.elevation ?? (await getElevation(location))
  const rainfall = climate.normals.annualRainfall
  const landCoverCode = estimateLandCoverCode(location, rainfall, elevationMeters)
  const landCoverLabel = getLandCoverLabel(landCoverCode)
  const regionType = getRegionType(elevationMeters, rainfall, landCoverCode)
  const urbanRural = getUrbanRural(location, landCoverCode)

  const result: ClassificationResult = {
    source: 'Rule engine on ESA WorldCover classes, NASA POWER normals and elevation',
    landCoverCode,
    landCoverLabel,
    regionType,
    urbanRural,
    elevationMeters,
    confidence: getConfidence(location, climate, elevationMeters, landCoverCode),
    ndviProxy: getNdviProxy(landCoverCode, rainfall),
    explanation: `${landCoverLabel} on ${withArticle(regionType.toLowerCase())}, ${urbanRural.toLowerCase()} setting.`,
  }

  await persistClassification(result)
  return result
}

async function getElevation({ latitude, longitude }: Coordinates) {
  const params = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude) })

  try {
    const data = await fetchJson<ElevationResponse>(`https://api.open-meteo.com/v1/elevation?${params}`, {
      timeoutMs: 7000,
    })
    const elevation = data.elevation?.[0]
    return typeof elevation === 'number' ? Math.round(elevation) : null
  } catch {
    return null
  }
}

export function isKnownCity(name: string) {
  const words = name.toLowerCase().split(/[^a-z]+/)
  return KNOWN_CITIES.some((city) => words.includes(city))
}

// Rules are checked top to bottom and the first match wins. Rainfall is the long-term
// yearly total in mm; most farmland in the Indian plains gets roughly 550 to 2,500 mm.
export function estimateLandCoverCode(location: LocationResult, rainfall: number, elevation: number | null) {
  if (isKnownCity(location.name)) return 50 // Built-up
  if (rainfall < 300) return 60 // Bare / sparse vegetation (arid)
  if (elevation !== null && elevation > 1600) return rainfall > 1000 ? 10 : 30 // wet slopes: trees, dry: grass
  if (rainfall < 550) return 20 // Shrubland (semi-arid)
  if (rainfall > 2500) return 10 // Tree cover (very wet)
  return 40 // Cropland
}

export function getRegionType(elevation: number | null, rainfall: number, landCoverCode: number) {
  if (elevation !== null && elevation > 1600) return 'Mountain'
  if (elevation !== null && elevation > 650) return 'Plateau'
  if (landCoverCode === 60 || rainfall < 300) return 'Desert / dryland'
  if (rainfall < 550) return 'Semi-arid plain'
  if (landCoverCode === 90 || rainfall > 1500) return 'Riverine plain'
  return 'Alluvial plain'
}

function getUrbanRural(location: LocationResult, landCoverCode: number) {
  if (landCoverCode === 50) return 'Urban'
  if (location.source === 'coordinates') return 'Rural'
  return landCoverCode === 40 ? 'Peri-urban / agricultural' : 'Rural'
}

function getConfidence(
  location: LocationResult,
  climate: ClimateResult,
  elevation: number | null,
  landCoverCode: number,
) {
  let confidence = 68
  if (location.source !== 'coordinates') confidence += 8
  if (climate.normals.source === 'NASA POWER') confidence += 10
  else if (climate.normals.source.startsWith('Saved')) confidence += 6
  if (elevation !== null) confidence += 7
  if ([40, 50, 90].includes(landCoverCode)) confidence += 5
  return Math.min(94, confidence)
}

// Not a real NDVI: a typical value for the land-cover class, nudged by how wet the place is.
export function getNdviProxy(landCoverCode: number, rainfall: number) {
  const baseByClass: Record<number, number> = {
    10: 0.78,
    20: 0.44,
    30: 0.5,
    40: 0.66,
    50: 0.28,
    60: 0.18,
    80: 0.08,
    90: 0.72,
  }
  const rainfallNudge = Math.min(0.12, Math.max(-0.08, (rainfall - 800) / 10000))
  return Math.round(((baseByClass[landCoverCode] ?? 0.42) + rainfallNudge) * 100) / 100
}

function withArticle(phrase: string) {
  return /^[aeiou]/.test(phrase) ? `an ${phrase}` : `a ${phrase}`
}

async function persistClassification(result: ClassificationResult) {
  await safeDb(() =>
    prisma!.landClassification.create({
      data: {
        landCoverCode: result.landCoverCode,
        landCoverLabel: result.landCoverLabel,
        regionType: result.regionType,
        urbanRural: result.urbanRural,
        elevationMeters: result.elevationMeters,
        confidence: result.confidence,
        rawPayload: result as object,
      },
    }),
  )
}
