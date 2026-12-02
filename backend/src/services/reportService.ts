import { env } from '../config/env.js'
import { prisma, safeDb } from '../db/prisma.js'
import type {
  ClassificationResult,
  ClimateResult,
  DashboardReport,
  DisasterResult,
  FarmingResult,
  LocationResult,
  ReportWarnings,
  SatelliteResult,
} from '../types/report.js'
import { classifyLocation } from './classificationService.js'
import { fallbackClimate, getClimate } from './climateService.js'
import { getDisastersWithStatus } from './disasterService.js'
import { getFarmingSuitability } from './farmingService.js'
import { geocodeLocation } from './geocodeService.js'
import { saveLocation } from './locationService.js'
import { buildGibsConfig, getSatellite, gibsImageDate } from './satelliteService.js'

// Without a database the report cache lives in memory. On Vercel a warm function instance
// keeps it between requests, so a repeated search comes back instantly.
const memoryCache = new Map<string, { report: DashboardReport; expiresAt: number }>()
const MEMORY_CACHE_LIMIT = 200

export async function buildReport(query: string, now = new Date()): Promise<DashboardReport> {
  const cacheKey = normalizeCacheKey(query)
  const cached = await readCache(cacheKey)
  if (cached) return { ...cached, cached: true }

  const warnings: ReportWarnings = []
  const location = await geocodeLocation(query)
  await saveLocation(location)

  // Independent lookups run together; classification and crops need the climate first.
  const [climate, satellite, hazards] = await Promise.all([
    withWarning('climate', warnings, () => getClimate(location, now), () => fallbackClimate(location, now)),
    withWarning('satellite', warnings, () => getSatellite(location, now), () => fallbackSatellite(location, now)),
    withWarning('disasters', warnings, () => getDisastersWithStatus(location), () => ({
      events: [] as DisasterResult[],
      failedSources: ['all hazard sources'],
    })),
  ])

  const classification = await withWarning(
    'classification',
    warnings,
    () => classifyLocation(location, climate),
    () => fallbackClassification(location),
  )
  const farming = await withWarning(
    'farming',
    warnings,
    () => getFarmingSuitability(climate, classification),
    () => fallbackFarming(climate),
  )

  addDataWarnings(climate, satellite, hazards.failedSources, warnings)

  const report: DashboardReport = {
    generatedAt: now.toISOString(),
    query,
    location,
    satellite,
    classification,
    climate,
    farming,
    disasters: hazards.events,
    explanation: explain(location, classification, farming, hazards.events),
    warnings,
    cached: false,
  }

  await writeCache(cacheKey, report)
  return report
}

function explain(
  location: LocationResult,
  classification: ClassificationResult,
  farming: FarmingResult,
  disasters: DisasterResult[],
) {
  const land = landPhrase(classification.landCoverLabel)
  const topCrop = farming.recommendations[0]
  const nearest = disasters[0]

  return {
    summary: `${location.name} is mostly ${land} on ${withArticle(classification.regionType.toLowerCase())}.`,
    farming: topCrop
      ? `${classification.urbanRural === 'Urban' ? 'In the farmland around it, ' : ''}${
          classification.urbanRural === 'Urban' ? topCrop.cropName.toLowerCase() : topCrop.cropName
        } scores highest for ${farming.month}, at ${topCrop.score}/100.`
      : 'None of the six crops we model scored well here.',
    disaster: nearest
      ? `The nearest recorded event is ${nearest.name}${nearest.year ? ` (${nearest.year})` : ''}${distancePhrase(nearest.distanceKm)}.`
      : 'No hazard events were found nearby in the sources we check.',
  }
}

function distancePhrase(distanceKm: number | undefined) {
  if (distanceKm === undefined) return ''
  return distanceKm < 5 ? ', in this area' : `, ${distanceKm} km away`
}

function landPhrase(label: string) {
  const phrases: Record<string, string> = {
    'Built-up': 'built-up land',
    'Bare sparse vegetation': 'bare ground with sparse vegetation',
  }
  return phrases[label] ?? label.toLowerCase()
}

function withArticle(phrase: string) {
  return /^[aeiou]/.test(phrase) ? `an ${phrase}` : `a ${phrase}`
}

function addDataWarnings(
  climate: ClimateResult,
  satellite: SatelliteResult,
  failedHazardSources: string[],
  warnings: ReportWarnings,
) {
  if (!climate.currentSource) {
    warnings.push({ service: 'climate', message: 'No current weather: Open-Meteo and MET Norway did not answer.' })
  } else if (climate.currentSource === 'MET Norway') {
    warnings.push({ service: 'climate', message: 'Current weather is from MET Norway because Open-Meteo did not answer.' })
  }

  if (climate.normals.source.startsWith('Saved')) {
    warnings.push({ service: 'climate', message: `NASA POWER did not answer, so we used ${climate.normals.source.toLowerCase()}.` })
  } else if (climate.normals.source.startsWith('Estimated')) {
    warnings.push({ service: 'climate', message: 'NASA POWER did not answer, so the climate normals are rough estimates.' })
  }

  if (satellite.scenes.length === 0) {
    warnings.push({ service: 'satellite', message: 'No recent clear Sentinel-2 or Landsat scene was found for this point.' })
  }

  if (failedHazardSources.length) {
    warnings.push({ service: 'disasters', message: `No answer from ${failedHazardSources.join(', ')}; the hazard list may be incomplete.` })
  }
}

async function withWarning<T>(
  service: string,
  warnings: ReportWarnings,
  operation: () => Promise<T>,
  fallback: () => T,
) {
  try {
    return await operation()
  } catch (error) {
    warnings.push({
      service,
      message: error instanceof Error ? error.message : `${service} service failed`,
    })
    return fallback()
  }
}

function normalizeCacheKey(query: string) {
  return query.trim().toLowerCase().replace(/\s+/g, ' ')
}

async function readCache(key: string) {
  const inMemory = memoryCache.get(key)
  if (inMemory && inMemory.expiresAt > Date.now()) return inMemory.report

  const row = await safeDb(() =>
    prisma!.reportCache.findUnique({
      where: { query: key },
    }),
  )

  if (!row || row.expiresAt < new Date()) return null
  return row.payload as DashboardReport
}

async function writeCache(key: string, report: DashboardReport) {
  const expiresAt = new Date(Date.now() + env.REPORT_CACHE_TTL_MINUTES * 60 * 1000)

  if (memoryCache.size >= MEMORY_CACHE_LIMIT) {
    const oldestKey = memoryCache.keys().next().value
    if (oldestKey !== undefined) memoryCache.delete(oldestKey)
  }
  memoryCache.set(key, { report, expiresAt: expiresAt.getTime() })

  await safeDb(() =>
    prisma!.reportCache.upsert({
      where: { query: key },
      update: { payload: report as object, expiresAt },
      create: { query: key, payload: report as object, expiresAt },
    }),
  )
}

export function clearMemoryCache() {
  memoryCache.clear()
}

function fallbackSatellite(location: LocationResult, now: Date): SatelliteResult {
  const imageDate = gibsImageDate(now)
  return {
    source: 'NASA GIBS (fallback)',
    imageDate,
    gibs: buildGibsConfig(location, imageDate),
    scenes: [],
  }
}

function fallbackClassification(location: LocationResult): ClassificationResult {
  const urban = location.name.toLowerCase().includes('delhi')
  return {
    source: 'Report fallback classification',
    landCoverCode: urban ? 50 : 40,
    landCoverLabel: urban ? 'Built-up' : 'Cropland',
    regionType: 'Alluvial plain',
    urbanRural: urban ? 'Urban' : 'Peri-urban / agricultural',
    elevationMeters: location.elevation ?? null,
    confidence: 50,
    ndviProxy: urban ? 0.28 : 0.62,
    explanation: 'Fallback classification generated from the place name only.',
  }
}

function fallbackFarming(climate: ClimateResult): FarmingResult {
  return {
    source: 'Report fallback crop recommendation',
    suitable: false,
    score: 0,
    month: climate.normals.month,
    recommendations: [],
    reasons: ['The crop engine failed, so no crops were scored.'],
  }
}
