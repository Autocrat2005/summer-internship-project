import { prisma, safeDb } from '../db/prisma.js'
import type { Coordinates, SatelliteResult, SatelliteSceneResult } from '../types/report.js'
import { roundCoordinate } from '../utils/geo.js'
import { fetchJson } from '../utils/http.js'

const GIBS_LAYER = 'MODIS_Terra_CorrectedReflectance_TrueColor'

type StacSearchResponse = {
  features?: {
    id: string
    collection?: string
    properties?: {
      datetime?: string
      'eo:cloud_cover'?: number
    }
    assets?: {
      thumbnail?: { href?: string }
      rendered_preview?: { href?: string }
    }
  }[]
}

export async function getSatellite(coordinates: Coordinates, now = new Date()): Promise<SatelliteResult> {
  const imageDate = gibsImageDate(now)
  const scenes = await getEarthSearchScenes(coordinates)

  await persistScenes(scenes)

  return {
    source: scenes.length ? 'NASA GIBS + Earth Search STAC' : 'NASA GIBS (no recent Earth Search scenes)',
    imageDate,
    gibs: buildGibsConfig(coordinates, imageDate),
    scenes,
  }
}

// Yesterday in UTC: today's MODIS swaths are usually still being processed.
export function gibsImageDate(now: Date) {
  return new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

export function buildGibsConfig({ latitude, longitude }: Coordinates, date: string) {
  // WMS 1.3.0 with EPSG:4326 expects the box as min lat, min lon, max lat, max lon.
  const half = 0.18
  const bbox = [latitude - half, longitude - half, latitude + half, longitude + half].map(roundCoordinate).join(',')

  return {
    service: 'NASA GIBS',
    layer: GIBS_LAYER,
    projection: 'EPSG:3857',
    tileMatrixSet: 'GoogleMapsCompatible_Level9',
    tileTemplate: `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${GIBS_LAYER}/default/${date}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`,
    previewUrl:
      'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0' +
      `&LAYERS=${GIBS_LAYER}&CRS=EPSG:4326&FORMAT=image/jpeg&WIDTH=600&HEIGHT=600&TIME=${date}&BBOX=${bbox}`,
  }
}

async function getEarthSearchScenes({ latitude, longitude }: Coordinates) {
  const body = {
    collections: ['sentinel-2-l2a', 'landsat-c2-l2'],
    // Scenes that cover the exact point, not just a box near it.
    intersects: { type: 'Point', coordinates: [roundCoordinate(longitude), roundCoordinate(latitude)] },
    limit: 6,
    query: {
      'eo:cloud_cover': {
        lt: 45,
      },
    },
    sortby: [{ field: 'properties.datetime', direction: 'desc' }],
  }

  try {
    const data = await fetchJson<StacSearchResponse>('https://earth-search.aws.element84.com/v1/search', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: {
        'content-type': 'application/json',
      },
      timeoutMs: 9000,
    })

    return (data.features ?? []).map<SatelliteSceneResult>((feature) => ({
      provider: 'Earth Search STAC',
      collection: feature.collection ?? 'unknown',
      sceneId: feature.id,
      acquisitionDate: feature.properties?.datetime,
      cloudCover: feature.properties?.['eo:cloud_cover'],
      // Landsat thumbnails sit in a requester-pays S3 bucket (s3://...), which a browser can't open.
      previewUrl: httpsOnly(feature.assets?.thumbnail?.href ?? feature.assets?.rendered_preview?.href),
    }))
  } catch {
    return []
  }
}

function httpsOnly(href: string | undefined) {
  return href?.startsWith('https://') ? href : undefined
}

async function persistScenes(scenes: SatelliteSceneResult[]) {
  await Promise.all(
    scenes.map((scene) =>
      safeDb(() =>
        prisma!.satelliteScene.create({
          data: {
            provider: scene.provider,
            collection: scene.collection,
            sceneId: scene.sceneId,
            acquisitionDate: scene.acquisitionDate ? new Date(scene.acquisitionDate) : undefined,
            cloudCover: scene.cloudCover,
            previewUrl: scene.previewUrl,
            rawPayload: scene as object,
          },
        }),
      ),
    ),
  )
}
