import { afterEach, describe, expect, it, vi } from 'vitest'
import { estimateLandCoverCode, getNdviProxy, getRegionType, isKnownCity } from '../src/services/classificationService.js'
import { getDisasters } from '../src/services/disasterService.js'
import { buildGibsConfig, gibsImageDate } from '../src/services/satelliteService.js'
import type { LocationResult } from '../src/types/report.js'

const place = (name: string): LocationResult => ({ name, latitude: 0, longitude: 0, source: 'open-meteo' })

describe('land-cover rules', () => {
  it('classifies Kurukshetra-like rainfall and height as cropland on an alluvial plain', () => {
    expect(estimateLandCoverCode(place('Kurukshetra'), 913, 255)).toBe(40)
    expect(getRegionType(255, 913, 40)).toBe('Alluvial plain')
  })

  it('treats big cities as built-up by name', () => {
    expect(isKnownCity('New Delhi')).toBe(true)
    expect(isKnownCity('Kurukshetra')).toBe(false)
    expect(estimateLandCoverCode(place('Delhi'), 752, 214)).toBe(50)
  })

  it('handles deserts, semi-arid land, hills and very wet places', () => {
    expect(estimateLandCoverCode(place('Jaisalmer'), 210, 225)).toBe(60)
    expect(estimateLandCoverCode(place('Jodhpur'), 420, 230)).toBe(20)
    expect(estimateLandCoverCode(place('Shimla'), 1500, 2200)).toBe(10)
    expect(estimateLandCoverCode(place('Leh'), 110, 3500)).toBe(60)
    expect(estimateLandCoverCode(place('Mawsynram'), 4000, 1400)).toBe(10)
  })

  it('keeps the NDVI estimate within a sensible band', () => {
    expect(getNdviProxy(40, 913)).toBeCloseTo(0.67, 2)
    expect(getNdviProxy(60, 50)).toBeGreaterThan(0)
  })
})

describe('NASA GIBS request', () => {
  it('sends the WMS 1.3.0 box latitude first, for yesterday', () => {
    const date = gibsImageDate(new Date('2026-12-02T06:00:00Z'))
    const config = buildGibsConfig({ latitude: 29.9695, longitude: 76.8783 }, date)

    expect(date).toBe('2026-12-01')
    expect(config.previewUrl).toContain('BBOX=29.7895,76.6983,30.1495,77.0583')
    expect(config.previewUrl).toContain('TIME=2026-12-01')
    expect(config.tileTemplate).toContain('/epsg3857/')
  })
})

describe('getDisasters', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('puts the nearest event first and reports its distance', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input)
        if (url.includes('earthquake.usgs.gov')) {
          return Response.json({
            features: [
              {
                properties: { title: 'M 5.1 - far away', mag: 5.1, time: Date.UTC(2023, 0, 1), place: 'Nepal' },
                geometry: { coordinates: [80.5, 29.5, 10] },
              },
            ],
          })
        }
        return Response.json({})
      }),
    )

    const events = await getDisasters({ latitude: 29.9695, longitude: 76.8783 })

    expect(events[0]?.name).toBe('Monsoon Flood')
    expect(events[0]?.distanceKm).toBeLessThan(10)
    expect(events.map((event) => event.distanceKm)).toEqual(
      [...events.map((event) => event.distanceKm)].sort((a, b) => (a ?? 0) - (b ?? 0)),
    )
  })
})
