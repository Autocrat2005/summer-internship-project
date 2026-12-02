import { findSavedPlaceNear, type PowerMonthly } from '../data/places.js'
import { prisma, safeDb } from '../db/prisma.js'
import type { ClimateHistoryPoint, ClimateNormals, ClimateResult, Coordinates } from '../types/report.js'
import { fetchJson } from '../utils/http.js'

const MONTH_KEYS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]
// 28.25 so that twelve months add up to an average year (365.25 days).
const DAYS_IN_MONTH = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

type CurrentWeather = {
  source: string
  observedAt: string | null
  temperature: number | null
  humidity: number | null
  precipitation: number | null
  pressure: number | null
  windSpeed: number | null
  raw: unknown
}

type MonthlyNormals = {
  source: string
  temperature: number[]
  rainfallPerDay: number[]
  humidity: (number | null)[]
  annualMeanTemperature: number | null
  raw: unknown
}

type OpenMeteoForecastResponse = {
  current?: {
    time?: string
    temperature_2m?: number
    relative_humidity_2m?: number
    precipitation?: number
    pressure_msl?: number
    wind_speed_10m?: number
  }
}

type MetNorwayResponse = {
  properties?: {
    timeseries?: {
      time: string
      data?: {
        instant?: {
          details?: {
            air_temperature?: number
            relative_humidity?: number
            air_pressure_at_sea_level?: number
            wind_speed?: number
          }
        }
        next_1_hours?: { details?: { precipitation_amount?: number } }
      }
    }[]
  }
}

type NasaPowerResponse = {
  properties?: {
    parameter?: {
      T2M?: PowerMonthly
      PRECTOTCORR?: PowerMonthly
      RH2M?: PowerMonthly
    }
  }
}

export async function getClimate(coordinates: Coordinates, now = new Date()): Promise<ClimateResult> {
  const [current, monthly] = await Promise.all([getCurrentWeather(coordinates), getMonthlyNormals(coordinates)])

  const monthIndex = now.getUTCMonth()
  const normals = summarizeNormals(monthly, monthIndex)
  const temperature = current?.temperature ?? null

  const climate: ClimateResult = {
    source: [current?.source, monthly.source].filter(Boolean).join(' + '),
    currentSource: current?.source ?? null,
    observedAt: current?.observedAt ?? null,
    temperature,
    humidity: current?.humidity ?? null,
    precipitation: current?.precipitation ?? null,
    pressure: current?.pressure ?? null,
    windSpeed: current?.windSpeed ?? null,
    normals,
    anomaly: temperature === null ? null : round1(temperature - normals.monthTemperature),
    history: buildHistory(monthly),
    raw: { current: current?.raw, normals: monthly.raw },
  }

  await persistClimate(climate)
  return climate
}

// ---- current conditions: Open-Meteo, then MET Norway -------------------------------------

async function getCurrentWeather(coordinates: Coordinates): Promise<CurrentWeather | null> {
  try {
    return await getOpenMeteoCurrent(coordinates)
  } catch {
    try {
      return await getMetNorwayCurrent(coordinates)
    } catch {
      return null
    }
  }
}

async function getOpenMeteoCurrent({ latitude, longitude }: Coordinates): Promise<CurrentWeather> {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: 'temperature_2m,relative_humidity_2m,precipitation,pressure_msl,wind_speed_10m',
    timezone: 'GMT',
  })
  const data = await fetchJson<OpenMeteoForecastResponse>(`https://api.open-meteo.com/v1/forecast?${params}`, {
    timeoutMs: 7000,
  })
  const current = data.current
  if (!current || !isNumber(current.temperature_2m)) throw new Error('Open-Meteo returned no current weather')

  return {
    source: 'Open-Meteo',
    observedAt: current.time ? `${current.time}:00Z` : null,
    temperature: normalizeNumber(current.temperature_2m),
    humidity: normalizeNumber(current.relative_humidity_2m),
    precipitation: normalizeNumber(current.precipitation),
    pressure: normalizeNumber(current.pressure_msl),
    windSpeed: normalizeNumber(current.wind_speed_10m),
    raw: data,
  }
}

async function getMetNorwayCurrent({ latitude, longitude }: Coordinates): Promise<CurrentWeather> {
  // MET Norway asks for at most 4 decimals in coordinates.
  const params = new URLSearchParams({ lat: latitude.toFixed(4), lon: longitude.toFixed(4) })
  const data = await fetchJson<MetNorwayResponse>(
    `https://api.met.no/weatherapi/locationforecast/2.0/compact?${params}`,
    { timeoutMs: 7000 },
  )
  const step = data.properties?.timeseries?.[0]
  const details = step?.data?.instant?.details
  if (!step || !details || !isNumber(details.air_temperature)) throw new Error('MET Norway returned no data')

  return {
    source: 'MET Norway',
    observedAt: step.time,
    temperature: normalizeNumber(details.air_temperature),
    humidity: normalizeNumber(details.relative_humidity),
    precipitation: normalizeNumber(step.data?.next_1_hours?.details?.precipitation_amount),
    pressure: normalizeNumber(details.air_pressure_at_sea_level),
    // m/s to km/h, to match Open-Meteo
    windSpeed: isNumber(details.wind_speed) ? normalizeNumber(details.wind_speed * 3.6) : null,
    raw: { time: step.time, details },
  }
}

// ---- long-term monthly normals: NASA POWER, then saved copy, then a rough estimate --------

async function getMonthlyNormals(coordinates: Coordinates): Promise<MonthlyNormals> {
  try {
    return await getPowerNormals(coordinates)
  } catch {
    return offlineNormals(coordinates)
  }
}

function offlineNormals(coordinates: Coordinates): MonthlyNormals {
  const saved = findSavedPlaceNear(coordinates.latitude, coordinates.longitude)
  if (saved) {
    return fromPower(`Saved NASA POWER normals (copied ${saved.normals.capturedAt})`, saved.normals, null)
  }
  return estimateNormals(coordinates)
}

// Used by the report if getClimate itself throws: no current weather, saved or estimated normals.
export function fallbackClimate(coordinates: Coordinates, now = new Date()): ClimateResult {
  const monthly = offlineNormals(coordinates)
  return {
    source: monthly.source,
    currentSource: null,
    observedAt: null,
    temperature: null,
    humidity: null,
    precipitation: null,
    pressure: null,
    windSpeed: null,
    normals: summarizeNormals(monthly, now.getUTCMonth()),
    anomaly: null,
    history: buildHistory(monthly),
  }
}

async function getPowerNormals({ latitude, longitude }: Coordinates): Promise<MonthlyNormals> {
  const params = new URLSearchParams({
    parameters: 'T2M,RH2M,PRECTOTCORR',
    community: 'AG',
    longitude: String(longitude),
    latitude: String(latitude),
    format: 'JSON',
  })
  const data = await fetchJson<NasaPowerResponse>(
    `https://power.larc.nasa.gov/api/temporal/climatology/point?${params}`,
    { timeoutMs: 10000 },
  )
  const parameter = data.properties?.parameter
  if (!parameter?.T2M || !parameter.PRECTOTCORR) throw new Error('NASA POWER returned no climatology')

  return fromPower('NASA POWER', { T2M: parameter.T2M, PRECTOTCORR: parameter.PRECTOTCORR, RH2M: parameter.RH2M }, data)
}

function fromPower(
  source: string,
  values: { T2M: PowerMonthly; PRECTOTCORR: PowerMonthly; RH2M?: PowerMonthly },
  raw: unknown,
): MonthlyNormals {
  // POWER marks missing values with -999.
  const valid = (value: number | undefined) => (isNumber(value) && value > -900 ? value : null)
  const temperature = MONTH_KEYS.map((key) => valid(values.T2M[key]))
  const rainfallPerDay = MONTH_KEYS.map((key) => valid(values.PRECTOTCORR[key]))

  if (temperature.some((value) => value === null) || rainfallPerDay.some((value) => value === null)) {
    throw new Error('NASA POWER climatology has gaps')
  }

  return {
    source,
    temperature: temperature as number[],
    rainfallPerDay: rainfallPerDay as number[],
    humidity: MONTH_KEYS.map((key) => valid(values.RH2M?.[key])),
    annualMeanTemperature: valid(values.T2M.ANN),
    raw,
  }
}

// Last resort when POWER is down for a place we have no copy of. Very rough on purpose:
// a seasonal temperature curve and a monsoon-heavy rainfall split for South Asian latitudes.
function estimateNormals({ latitude }: Coordinates): MonthlyNormals {
  const absLat = Math.abs(latitude)
  const tropical = absLat < 23.5
  const mean = tropical ? 26.5 : absLat < 35 ? 24 : 12
  const swing = tropical ? 3 : absLat < 35 ? 9 : 10
  const warmestMonth = latitude >= 0 ? 5 : 11
  const annualRain = tropical ? 1200 : absLat < 35 ? 800 : 700
  const monsoonShare = latitude > 5 && latitude < 35 ? 0.75 : 4 / 12

  const temperature = MONTH_LABELS.map((_, month) => round1(mean + swing * Math.cos(((month - warmestMonth) * Math.PI) / 6)))
  const rainfallPerDay = MONTH_LABELS.map((_, month) => {
    const isMonsoon = month >= 5 && month <= 8
    const share = isMonsoon ? monsoonShare / 4 : (1 - monsoonShare) / 8
    return Math.round(((annualRain * share) / DAYS_IN_MONTH[month]) * 100) / 100
  })

  return {
    source: 'Estimated normals (fallback)',
    temperature,
    rainfallPerDay,
    humidity: MONTH_LABELS.map(() => null),
    annualMeanTemperature: round1(mean),
    raw: null,
  }
}

function summarizeNormals(monthly: MonthlyNormals, monthIndex: number): ClimateNormals {
  const monthlyRain = monthly.rainfallPerDay.map((perDay, month) => perDay * DAYS_IN_MONTH[month])
  const meanTemperature = monthly.temperature.reduce((sum, value) => sum + value, 0) / 12

  return {
    source: monthly.source,
    annualRainfall: Math.round(monthlyRain.reduce((sum, value) => sum + value, 0)),
    annualMeanTemperature: round1(monthly.annualMeanTemperature ?? meanTemperature),
    month: MONTH_NAMES[monthIndex],
    monthTemperature: round1(monthly.temperature[monthIndex]),
    monthRainfall: Math.round(monthlyRain[monthIndex]),
    monthHumidity: normalizeNumber(monthly.humidity[monthIndex]),
  }
}

function buildHistory(monthly: MonthlyNormals): ClimateHistoryPoint[] {
  return MONTH_LABELS.map((label, month) => ({
    label,
    temperature: round1(monthly.temperature[month]),
    rainfall: Math.round(monthly.rainfallPerDay[month] * DAYS_IN_MONTH[month]),
    humidity: normalizeNumber(monthly.humidity[month]),
  }))
}

function normalizeNumber(value: unknown) {
  return isNumber(value) ? round1(value) : null
}

function round1(value: number) {
  return Math.round(value * 10) / 10
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

async function persistClimate(climate: ClimateResult) {
  await safeDb(() =>
    prisma!.climateRecord.create({
      data: {
        source: climate.source,
        temperature: climate.temperature,
        humidity: climate.humidity,
        precipitation: climate.precipitation,
        pressure: climate.pressure,
        windSpeed: climate.windSpeed,
        rawPayload: climate.raw === undefined ? undefined : (climate.raw as object),
      },
    }),
  )
}
