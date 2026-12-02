import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.js'
import { clearMemoryCache } from '../src/services/reportService.js'

const app = createApp()

describe('report API', () => {
  beforeEach(() => {
    // Month-dependent results (crop season, normals) are checked for early December.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-02T06:00:00Z'))
    clearMemoryCache()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('returns the full report for Kurukshetra', async () => {
    stubSuccessfulFetch()

    const response = await request(app).get('/api/report?query=Kurukshetra').expect(200)
    const body = response.body

    expect(body.location.name).toBe('Kurukshetra')
    expect(body.location.elevation).toBe(255)
    expect(body.satellite.scenes[0].provider).toBe('Earth Search STAC')
    expect(body.satellite.gibs.previewUrl).toContain('BBOX=29.7895,76.6983')
    expect(body.climate.temperature).toBe(21.2)
    // Sum of the twelve monthly totals (mm/day x days in month)
    expect(body.climate.normals.annualRainfall).toBe(914)
    expect(body.climate.normals.month).toBe('December')
    expect(body.climate.anomaly).toBe(6.6)
    expect(body.classification.landCoverLabel).toBe('Cropland')
    expect(body.classification.regionType).toBe('Alluvial plain')
    expect(body.farming.recommendations[0].cropName).toBe('Wheat')
    expect(body.disasters[0].name).toBe('Monsoon Flood')
    expect(body.explanation.summary).toBe('Kurukshetra is mostly cropland on an alluvial plain.')
    expect(body.warnings).toEqual([])
  })

  it('answers a repeated search from the cache', async () => {
    stubSuccessfulFetch()

    await request(app).get('/api/report?query=Delhi').expect(200)
    const second = await request(app).get('/api/report?query=delhi').expect(200)

    expect(second.body.cached).toBe(true)
    expect(second.body.classification.landCoverLabel).toBe('Built-up')
  })

  it('uses MET Norway when Open-Meteo is rate-limited', async () => {
    stubSuccessfulFetch({ openMeteoDown: true })

    const response = await request(app).get('/api/report?query=Kurukshetra').expect(200)

    expect(response.body.climate.currentSource).toBe('MET Norway')
    expect(response.body.climate.temperature).toBe(20.9)
    expect(response.body.climate.windSpeed).toBe(4)
  })

  it('still gives a sensible Kurukshetra report when every API is down', async () => {
    stubFailingFetch()

    const response = await request(app).get('/api/report?query=Kurukshetra').expect(200)
    const body = response.body

    expect(body.climate.normals.source).toContain('Saved NASA POWER normals')
    expect(body.climate.temperature).toBeNull()
    expect(body.classification.landCoverLabel).toBe('Cropland')
    expect(body.farming.recommendations[0].cropName).toBe('Wheat')
    expect(body.warnings.length).toBeGreaterThan(0)
  })

  it('keeps coordinate searches usable when every API is down', async () => {
    stubFailingFetch()

    const response = await request(app).get('/api/report?query=26.8,83.4').expect(200)

    expect(response.body.location.name).toContain('AOI')
    expect(response.body.climate.normals.source).toContain('Estimated')
    expect(response.body.satellite.scenes).toEqual([])
    expect(response.body.warnings.map((warning: { service: string }) => warning.service)).toContain('satellite')
  })

  it('rejects an empty query', async () => {
    const response = await request(app).get('/api/report?query=').expect(400)
    expect(response.body.error).toBe('Validation failed')
  })
})

function stubFailingFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('network unavailable')
    }),
  )
}

function stubSuccessfulFetch({ openMeteoDown = false } = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL) => {
      const url = String(input)

      if (url.includes('api.open-meteo.com/v1/forecast')) {
        if (openMeteoDown) {
          return Response.json({ error: true, reason: 'Daily API request limit exceeded.' }, { status: 429 })
        }
        return Response.json({
          current: {
            time: '2026-12-02T06:00',
            temperature_2m: 21.2,
            relative_humidity_2m: 48,
            precipitation: 0,
            pressure_msl: 1018,
            wind_speed_10m: 6.1,
          },
        })
      }

      if (url.includes('api.met.no')) {
        return Response.json({
          properties: {
            timeseries: [
              {
                time: '2026-12-02T06:00:00Z',
                data: {
                  instant: {
                    details: {
                      air_temperature: 20.9,
                      relative_humidity: 54.6,
                      air_pressure_at_sea_level: 1021.2,
                      wind_speed: 1.1,
                    },
                  },
                  next_1_hours: { details: { precipitation_amount: 0 } },
                },
              },
            ],
          },
        })
      }

      if (url.includes('power.larc.nasa.gov')) {
        return Response.json({
          properties: {
            parameter: {
              T2M: {
                JAN: 13.07, FEB: 16.61, MAR: 22.6, APR: 29.29, MAY: 34.22, JUN: 35.16,
                JUL: 31.96, AUG: 29.64, SEP: 27.68, OCT: 24.35, NOV: 19.22, DEC: 14.62, ANN: 24.9,
              },
              PRECTOTCORR: {
                JAN: 0.89, FEB: 1.12, MAR: 0.94, APR: 0.74, MAY: 1.13, JUN: 3.89,
                JUL: 7.95, AUG: 7.76, SEP: 4.66, OCT: 0.35, NOV: 0.15, DEC: 0.32, ANN: 2.5,
              },
              RH2M: {
                JAN: 46.27, FEB: 44.9, MAR: 37.33, APR: 27.75, MAY: 24.05, JUN: 37.26,
                JUL: 63.31, AUG: 74.83, SEP: 70.65, OCT: 52.43, NOV: 45.32, DEC: 44.25, ANN: 47.4,
              },
            },
          },
        })
      }

      if (url.includes('/elevation?')) {
        return Response.json({ elevation: [255] })
      }

      if (url.includes('earth-search.aws.element84.com')) {
        return Response.json({
          features: [
            {
              id: 'S2C_43RFP_20261129_0_L2A',
              collection: 'sentinel-2-l2a',
              properties: { datetime: '2026-11-29T05:40:37Z', 'eo:cloud_cover': 0 },
              assets: { thumbnail: { href: 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/x/thumbnail.jpg' } },
            },
          ],
        })
      }

      if (url.includes('earthquake.usgs.gov')) {
        return Response.json({
          features: [
            {
              properties: {
                title: 'M 4.8 - regional earthquake',
                mag: 4.8,
                time: Date.UTC(2024, 3, 3),
                place: 'near northern India',
              },
              geometry: { coordinates: [76.9, 30.6, 10] },
            },
          ],
        })
      }

      if (url.includes('eonet.gsfc.nasa.gov')) {
        return Response.json({ events: [] })
      }

      if (url.includes('gdacs.org')) {
        return Response.json({ features: [] })
      }

      return Response.json({})
    }),
  )
}
