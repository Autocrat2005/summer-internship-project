import { cropRules, type CropRuleDefinition } from '../data/cropRules.js'
import { prisma, safeDb } from '../db/prisma.js'
import type {
  ClassificationResult,
  ClimateResult,
  CropRecommendationResult,
  FarmingResult,
} from '../types/report.js'

const BASE_SCORE = 35
const TEMPERATURE_WEIGHT = 30
const RAINFALL_WEIGHT = 30
const HUMIDITY_WEIGHT = 15
const NO_HUMIDITY_RULE_POINTS = 10
const LAND_MATCH_POINTS = 18

// Crops are scored against this month's long-term normal temperature and humidity and the
// yearly rainfall, so the list changes with the season (Rabi crops rank high in winter,
// Kharif crops in the monsoon months). Irrigation is not taken into account.
export async function getFarmingSuitability(
  climate: ClimateResult,
  classification: ClassificationResult,
): Promise<FarmingResult> {
  const { month, monthTemperature: temperature, annualRainfall: rainfall } = climate.normals
  const humidity = climate.normals.monthHumidity ?? 55

  const ranked = cropRules
    .map((rule) => {
      const recommendation = scoreCrop(rule, { month, temperature, rainfall, humidity }, classification)
      const offCentre =
        offCentreBy(temperature, rule.minTemperature, rule.maxTemperature) +
        offCentreBy(rainfall, rule.minRainfall, rule.maxRainfall)
      return { recommendation, offCentre }
    })
    // Highest score first; on a tie, the crop whose ranges this place sits nearer the middle of wins.
    .sort((a, b) => b.recommendation.score - a.recommendation.score || a.offCentre - b.offCentre)
    .map((item) => item.recommendation)

  const top = ranked.slice(0, 4)
  const score = top[0]?.score ?? 0
  const result: FarmingResult = {
    source: 'Rule-based crop suitability engine',
    suitable: score >= 70,
    score,
    month,
    recommendations: top,
    reasons: [
      `Scored with ${month} normals from ${climate.normals.source}: ${temperature} °C and ${formatMm(rainfall)} of rain a year.`,
      classification.urbanRural === 'Urban'
        ? 'Mostly built-up, so the scores describe the farmland around it. Irrigation is not taken into account.'
        : `${classification.urbanRural} setting. Irrigation is not taken into account.`,
    ],
  }

  await persistRecommendations(top)
  return result
}

type Conditions = { month: string; temperature: number; rainfall: number; humidity: number }

export function scoreCrop(
  rule: CropRuleDefinition,
  { month, temperature, rainfall, humidity }: Conditions,
  classification: ClassificationResult,
): CropRecommendationResult {
  const reasons: string[] = []
  const hasHumidityRule = rule.minHumidity !== undefined || rule.maxHumidity !== undefined
  let raw = BASE_SCORE

  raw += rangeScore(temperature, rule.minTemperature, rule.maxTemperature, TEMPERATURE_WEIGHT)
  reasons.push(describeTemperature(month, temperature, rule))

  raw += rangeScore(rainfall, rule.minRainfall, rule.maxRainfall, RAINFALL_WEIGHT)
  reasons.push(describeRainfall(rainfall, rule))

  if (hasHumidityRule) {
    const min = rule.minHumidity ?? 0
    const max = rule.maxHumidity ?? 100
    raw += rangeScore(humidity, min, max, HUMIDITY_WEIGHT)
    if (humidity < min) reasons.push(`${month} humidity of ${humidity}% is below the ${min}% it likes.`)
    if (humidity > max) reasons.push(`${month} humidity of ${humidity}% is above the ${max}% it likes.`)
  } else {
    raw += NO_HUMIDITY_RULE_POINTS
  }

  const landMatch = matchesLand(rule.preferredLand, classification)
  if (landMatch) {
    raw += LAND_MATCH_POINTS
    reasons.push(
      landMatch === 'land cover'
        ? `Grows well on ${classification.landCoverLabel.toLowerCase()}.`
        : `Suits ${withArticle(classification.regionType.toLowerCase())}.`,
    )
  }

  // Scale so a crop that fits every range scores exactly 100.
  const best =
    BASE_SCORE + TEMPERATURE_WEIGHT + RAINFALL_WEIGHT + (hasHumidityRule ? HUMIDITY_WEIGHT : NO_HUMIDITY_RULE_POINTS) + LAND_MATCH_POINTS
  const score = Math.round((raw / best) * 100)

  return {
    cropName: rule.cropName,
    season: rule.season,
    score,
    suitable: score >= 70,
    reasons,
  }
}

// 0 at the middle of the range, 0.5 at either edge.
function offCentreBy(value: number, min: number, max: number) {
  return Math.abs(value - (min + max) / 2) / (max - min)
}

// Full points inside the range; outside it, points fall off in a straight line.
export function rangeScore(value: number, min: number, max: number, weight: number) {
  if (value >= min && value <= max) return weight
  const distance = value < min ? min - value : value - max
  const tolerance = Math.max(8, (max - min) * 0.7)
  return Math.max(0, weight * (1 - distance / tolerance))
}

function describeTemperature(month: string, temperature: number, rule: CropRuleDefinition) {
  const range = `${rule.minTemperature}–${rule.maxTemperature} °C`
  if (temperature < rule.minTemperature) {
    return `${month} normal of ${temperature} °C is ${round1(rule.minTemperature - temperature)} °C below its ${range} range.`
  }
  if (temperature > rule.maxTemperature) {
    return `${month} normal of ${temperature} °C is ${round1(temperature - rule.maxTemperature)} °C above its ${range} range.`
  }
  return `${month} normal of ${temperature} °C is inside its ${range} range.`
}

function describeRainfall(rainfall: number, rule: CropRuleDefinition) {
  if (rainfall < rule.minRainfall) {
    return `${formatMm(rainfall)} of rain a year is short of the ${formatMm(rule.minRainfall)} it needs, so it would need irrigation.`
  }
  if (rainfall > rule.maxRainfall) {
    return `${formatMm(rainfall)} of rain a year is more than its ${formatMm(rule.maxRainfall)} upper limit.`
  }
  return `${formatMm(rainfall)} of rain a year fits its ${rule.minRainfall.toLocaleString('en-IN')}–${formatMm(rule.maxRainfall)} need.`
}

// Says whether the crop's preferred land matched the land-cover class or the region type.
function matchesLand(preferredLand: string[], classification: ClassificationResult) {
  const wanted = preferredLand.map((land) => land.toLowerCase())
  if (wanted.some((land) => classification.landCoverLabel.toLowerCase().includes(land))) return 'land cover'
  if (wanted.some((land) => classification.regionType.toLowerCase().includes(land))) return 'region'
  return null
}

function withArticle(phrase: string) {
  return /^[aeiou]/.test(phrase) ? `an ${phrase}` : `a ${phrase}`
}

function formatMm(value: number) {
  return `${Math.round(value).toLocaleString('en-IN')} mm`
}

function round1(value: number) {
  return Math.round(value * 10) / 10
}

async function persistRecommendations(recommendations: CropRecommendationResult[]) {
  await Promise.all(
    recommendations.map((recommendation) =>
      safeDb(() =>
        prisma!.cropRecommendation.create({
          data: {
            cropName: recommendation.cropName,
            score: recommendation.score,
            suitable: recommendation.suitable,
            reasons: recommendation.reasons,
            rawPayload: recommendation as object,
          },
        }),
      ),
    ),
  )
}
