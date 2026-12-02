import { describe, expect, it } from 'vitest'
import { cropRules } from '../src/data/cropRules.js'
import type { ClassificationResult, ClimateResult } from '../src/types/report.js'
import { getFarmingSuitability, rangeScore, scoreCrop } from '../src/services/farmingService.js'

function climateWith(normals: Partial<ClimateResult['normals']>): ClimateResult {
  return {
    source: 'test',
    currentSource: null,
    observedAt: null,
    temperature: null,
    humidity: null,
    precipitation: null,
    pressure: null,
    windSpeed: null,
    anomaly: null,
    history: [],
    normals: {
      source: 'NASA POWER',
      annualRainfall: 900,
      annualMeanTemperature: 25,
      month: 'Dec',
      monthTemperature: 15,
      monthRainfall: 10,
      monthHumidity: 45,
      ...normals,
    },
  }
}

const cropland: ClassificationResult = {
  source: 'test',
  landCoverCode: 40,
  landCoverLabel: 'Cropland',
  regionType: 'Alluvial plain',
  urbanRural: 'Rural',
  elevationMeters: 255,
  confidence: 90,
  ndviProxy: 0.67,
  explanation: 'test',
}

describe('getFarmingSuitability', () => {
  it('ranks rice first for warm, humid, wet cropland', async () => {
    const result = await getFarmingSuitability(
      climateWith({ month: 'July', monthTemperature: 30, monthHumidity: 72, annualRainfall: 1600 }),
      { ...cropland, regionType: 'Riverine plain' },
    )

    expect(result.suitable).toBe(true)
    expect(result.recommendations[0]?.cropName).toBe('Rice')
    expect(result.recommendations[0]?.score).toBeGreaterThanOrEqual(80)
  })

  it('puts Rabi crops on top for a Kurukshetra-like December', async () => {
    const result = await getFarmingSuitability(
      climateWith({ month: 'December', monthTemperature: 14.6, monthHumidity: 44, annualRainfall: 913 }),
      cropland,
    )
    const names = result.recommendations.map((crop) => crop.cropName)

    expect(names.slice(0, 2)).toEqual(['Wheat', 'Mustard'])
    expect(names).not.toContain('Sugarcane')
    expect(result.month).toBe('December')
  })

  it('switches to Kharif crops in July for the same place', async () => {
    const result = await getFarmingSuitability(
      climateWith({ month: 'July', monthTemperature: 32, monthHumidity: 63, annualRainfall: 913 }),
      cropland,
    )
    const names = result.recommendations.map((crop) => crop.cropName)

    expect(names[0]).toBe('Maize')
    expect(names).toContain('Rice')
  })

  it('explains why a crop lost points', () => {
    const rice = cropRules.find((rule) => rule.cropName === 'Rice')!
    const scored = scoreCrop(rice, { month: 'December', temperature: 14.6, rainfall: 913, humidity: 44 }, cropland)
    const reasons = scored.reasons.join(' ')

    expect(scored.score).toBeLessThan(80)
    expect(reasons).toContain('below its 22–35 °C range')
    expect(reasons).toContain('irrigation')
    expect(reasons).toContain('humidity of 44%')
  })
})

describe('rangeScore', () => {
  it('gives full weight inside the range and falls off outside it', () => {
    expect(rangeScore(20, 12, 28, 30)).toBe(30)
    expect(rangeScore(30, 12, 28, 30)).toBeLessThan(30)
    expect(rangeScore(100, 12, 28, 30)).toBe(0)
  })
})
