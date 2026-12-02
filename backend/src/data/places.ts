import type { LocationResult } from '../types/report.js'

// Monthly long-term averages as NASA POWER returns them:
// T2M = air temperature at 2 m (C), PRECTOTCORR = rainfall (mm/day), RH2M = humidity (%).
export type PowerMonthly = Record<string, number>

export type PowerSnapshot = {
  capturedAt: string
  T2M: PowerMonthly
  PRECTOTCORR: PowerMonthly
  RH2M: PowerMonthly
}

type SavedPlace = LocationResult & {
  // Copy of the NASA POWER climatology for this point, used only when the live API fails.
  normals: PowerSnapshot
}

// The two places we used while building and testing the project. Their coordinates,
// elevation (Open-Meteo) and climate normals (NASA POWER) were fetched on 2 Dec 2026,
// so the demo still makes sense if one of the public APIs is down during a test.
export const savedPlaces: Record<string, SavedPlace> = {
  kurukshetra: {
    name: 'Kurukshetra',
    latitude: 29.9695,
    longitude: 76.8783,
    country: 'India',
    adminRegion: 'Haryana',
    elevation: 255,
    source: 'seed',
    normals: {
      capturedAt: '2026-12-02',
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
  delhi: {
    name: 'Delhi',
    latitude: 28.6139,
    longitude: 77.209,
    country: 'India',
    adminRegion: 'Delhi',
    elevation: 214,
    source: 'seed',
    normals: {
      capturedAt: '2026-12-02',
      T2M: {
        JAN: 13.61, FEB: 17.4, MAR: 23.63, APR: 30.44, MAY: 35.05, JUN: 35.88,
        JUL: 32.27, AUG: 29.79, SEP: 28.32, OCT: 25.18, NOV: 20.08, DEC: 15.24, ANN: 25.6,
      },
      PRECTOTCORR: {
        JAN: 0.53, FEB: 0.79, MAR: 0.58, APR: 0.51, MAY: 1.07, JUN: 2.68,
        JUL: 7.0, AUG: 6.54, SEP: 4.04, OCT: 0.43, NOV: 0.12, DEC: 0.25, ANN: 2.06,
      },
      RH2M: {
        JAN: 44.2, FEB: 41.2, MAR: 32.92, APR: 24.19, MAY: 23.38, JUN: 36.42,
        JUL: 62.72, AUG: 74.9, SEP: 69.39, OCT: 51.25, NOV: 43.34, DEC: 42.18, ANN: 45.56,
      },
    },
  },
}

// "new delhi" should find the Delhi entry too.
const aliases: Record<string, string> = {
  'new delhi': 'delhi',
}

export function findSavedPlace(query: string) {
  const key = query.trim().toLowerCase()
  return savedPlaces[aliases[key] ?? key]
}

// A saved place within ~15 km of the given point (so "29.97, 76.88" also gets the snapshot).
export function findSavedPlaceNear(latitude: number, longitude: number) {
  return Object.values(savedPlaces).find(
    (place) => Math.abs(place.latitude - latitude) < 0.15 && Math.abs(place.longitude - longitude) < 0.15,
  )
}

export function toLocation(place: SavedPlace): LocationResult {
  const { normals: _normals, ...location } = place
  return location
}
