import { seededDisasters } from '../data/disasters.js'
import { prisma, safeDb } from '../db/prisma.js'
import type { Coordinates, DisasterResult } from '../types/report.js'
import { distanceKm } from '../utils/geo.js'
import { fetchJson } from '../utils/http.js'

type EonetResponse = {
  events?: {
    title: string
    categories?: { title: string }[]
    geometry?: { date?: string; coordinates?: [number, number] }[]
  }[]
}

type UsgsEarthquakeResponse = {
  features?: {
    properties?: {
      title?: string
      mag?: number
      time?: number
      place?: string
    }
    geometry?: {
      coordinates?: [number, number, number]
    }
  }[]
}

type GdacsResponse = {
  features?: {
    properties?: {
      name?: string
      eventname?: string
      eventtype?: string
      alertlevel?: string
      fromdate?: string
      country?: string
      severitydata?: { severitytext?: string }
    }
    geometry?: {
      type?: string
      coordinates?: unknown
    }
  }[]
}

const GDACS_TYPES: Record<string, string> = {
  EQ: 'Earthquake',
  TC: 'Tropical cyclone',
  FL: 'Flood',
  VO: 'Volcano',
  WF: 'Wildfire',
  DR: 'Drought',
}

export async function getDisasters(coordinates: Coordinates): Promise<DisasterResult[]> {
  return (await getDisastersWithStatus(coordinates)).events
}

// Same as getDisasters, but also says which live sources did not answer.
export async function getDisastersWithStatus(coordinates: Coordinates) {
  const failedSources: string[] = []
  const [seeded, eonet, earthquakes, gdacs] = await Promise.all([
    Promise.resolve(getSeededNearby(coordinates)),
    getEonetEvents(coordinates, failedSources),
    getEarthquakes(coordinates, failedSources),
    getGdacsEvents(coordinates, failedSources),
  ])

  // Nearest first, so the top event is the one most relevant to the searched place.
  const events = [...seeded, ...gdacs, ...eonet, ...earthquakes]
    .map((event) => withDistance(coordinates, event))
    .sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity))
    .slice(0, 8)

  await persistDisasters(events)
  return { events, failedSources }
}

function withDistance(origin: Coordinates, event: DisasterResult): DisasterResult {
  if (event.latitude === undefined || event.longitude === undefined) return event
  return {
    ...event,
    distanceKm: Math.round(distanceKm(origin, { latitude: event.latitude, longitude: event.longitude })),
  }
}

function getSeededNearby(coordinates: Coordinates) {
  return seededDisasters.filter((event) => {
    if (event.latitude === undefined || event.longitude === undefined) return false
    return distanceKm(coordinates, { latitude: event.latitude, longitude: event.longitude }) <= 350
  })
}

async function getEonetEvents(coordinates: Coordinates, failed: string[]) {
  // EONET's bbox is min lon, max lat, max lon, min lat (upper-left then lower-right corner).
  const box = [
    coordinates.longitude - 6,
    coordinates.latitude + 6,
    coordinates.longitude + 6,
    coordinates.latitude - 6,
  ].map((value) => value.toFixed(2))

  try {
    const data = await fetchJson<EonetResponse>(
      `https://eonet.gsfc.nasa.gov/api/v3/events?status=all&limit=50&bbox=${box.join(',')}`,
      { timeoutMs: 8000 },
    )

    return (data.events ?? [])
      .flatMap<DisasterResult>((event) => {
        const geometry = event.geometry?.find((item) => Array.isArray(item.coordinates))
        const point = geometry?.coordinates
        if (!point) return []

        const [longitude, latitude] = point
        if (distanceKm(coordinates, { latitude, longitude }) > 600) return []

        return [
          {
            // EONET titles often end in an internal id ("Wildfire in India 1034077").
            name: event.title.replace(/\s+\d{5,}$/, ''),
            type: event.categories?.[0]?.title ?? 'Natural Event',
            year: geometry?.date ? new Date(geometry.date).getFullYear() : undefined,
            severity: 'Medium',
            reason: 'NASA EONET reported an event within the search radius.',
            source: 'NASA EONET',
            latitude,
            longitude,
          },
        ]
      })
      .slice(0, 4)
  } catch {
    failed.push('NASA EONET')
    return []
  }
}

async function getEarthquakes(coordinates: Coordinates, failed: string[]) {
  const start = new Date()
  start.setFullYear(start.getFullYear() - 6)
  const params = new URLSearchParams({
    format: 'geojson',
    latitude: String(coordinates.latitude),
    longitude: String(coordinates.longitude),
    maxradiuskm: '500',
    minmagnitude: '4.5',
    starttime: start.toISOString().slice(0, 10),
    orderby: 'time',
    limit: '5',
  })

  try {
    const data = await fetchJson<UsgsEarthquakeResponse>(
      `https://earthquake.usgs.gov/fdsnws/event/1/query?${params.toString()}`,
      { timeoutMs: 8000 },
    )

    return (data.features ?? []).flatMap<DisasterResult>((feature) => {
      const coordinates = feature.geometry?.coordinates
      if (!coordinates) return []

      const magnitude = feature.properties?.mag ?? 0
      return [
        {
          // USGS titles repeat the place ("M 4.6 - 3 km WSW of ..."), which the reason already shows.
          name: magnitude ? `Magnitude ${magnitude.toFixed(1)} earthquake` : (feature.properties?.title ?? 'Earthquake'),
          type: 'Earthquake',
          year: feature.properties?.time ? new Date(feature.properties.time).getFullYear() : undefined,
          severity: magnitude >= 6 ? 'High' : 'Medium',
          reason: feature.properties?.place ?? `Magnitude ${magnitude} seismic event.`,
          source: 'USGS Earthquake API',
          longitude: coordinates[0],
          latitude: coordinates[1],
        },
      ]
    })
  } catch {
    failed.push('USGS')
    return []
  }
}

async function getGdacsEvents(coordinates: Coordinates, failed: string[]) {
  const to = new Date()
  const from = new Date()
  from.setFullYear(from.getFullYear() - 1)
  const params = new URLSearchParams({
    eventlist: 'EQ;TC;FL;VO;WF;DR',
    fromdate: from.toISOString().slice(0, 10),
    todate: to.toISOString().slice(0, 10),
    alertlevel: 'green;orange;red',
  })

  try {
    const data = await fetchJson<GdacsResponse>(
      `https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?${params.toString()}`,
      { timeoutMs: 9000 },
    )

    return (data.features ?? [])
      .flatMap<DisasterResult>((feature) => {
        const point = extractGeometryPoint(feature.geometry?.coordinates)
        if (!point) return []
        if (distanceKm(coordinates, point) > 700) return []

        const properties = feature.properties
        const alert = properties?.alertlevel?.toLowerCase()
        const severity = alert === 'red' ? 'High' : alert === 'orange' ? 'Medium' : 'Low'
        const date = properties?.fromdate
        const severityText = properties?.severitydata?.severitytext

        return [
          {
            // eventname is often an empty string, so fall through with || rather than ??
            name: properties?.eventname || properties?.name || 'GDACS event',
            type: GDACS_TYPES[properties?.eventtype ?? ''] ?? properties?.eventtype ?? 'Multi-hazard alert',
            year: date ? new Date(date).getFullYear() : undefined,
            severity,
            reason: severityText
              ? `${severityText} (GDACS ${alert ?? ''} alert).`
              : `GDACS ${alert ?? ''} alert near ${properties?.country ?? 'the area'}.`,
            source: 'GDACS',
            latitude: point.latitude,
            longitude: point.longitude,
          },
        ]
      })
      .slice(0, 4)
  } catch {
    failed.push('GDACS')
    return []
  }
}

function extractGeometryPoint(coordinates: unknown): Coordinates | null {
  if (!Array.isArray(coordinates)) return null

  if (typeof coordinates[0] === 'number' && typeof coordinates[1] === 'number') {
    return {
      longitude: coordinates[0],
      latitude: coordinates[1],
    }
  }

  return extractGeometryPoint(coordinates[0])
}

async function persistDisasters(events: DisasterResult[]) {
  await Promise.all(
    events.map((event) =>
      safeDb(() =>
        prisma!.disasterEvent.create({
          data: {
            name: event.name,
            type: event.type,
            year: event.year,
            severity: event.severity,
            reason: event.reason,
            source: event.source,
            latitude: event.latitude,
            longitude: event.longitude,
            rawPayload: event as object,
          },
        }),
      ),
    ),
  )
}
