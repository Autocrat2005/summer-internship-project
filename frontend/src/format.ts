// Official ESA WorldCover legend colours, so the swatch matches their published maps.
export const WORLDCOVER_COLOURS: Record<number, string> = {
  10: '#006400',
  20: '#ffbb22',
  30: '#ffff4c',
  40: '#f096ff',
  50: '#fa0000',
  60: '#b4b4b4',
  70: '#f0f0f0',
  80: '#0064c8',
  90: '#0096a0',
  95: '#00cf75',
  100: '#fae6a0',
}

export function formatCoordinates(latitude: number, longitude: number) {
  const lat = `${Math.abs(latitude).toFixed(4)}° ${latitude >= 0 ? 'N' : 'S'}`
  const lon = `${Math.abs(longitude).toFixed(4)}° ${longitude >= 0 ? 'E' : 'W'}`
  return `${lat}, ${lon}`
}

export function formatDate(iso: string) {
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso))
}

export function formatTime(iso: string) {
  return new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(
    new Date(iso),
  )
}

export function formatDateTime(iso: string) {
  return `${formatDate(iso)}, ${formatTime(iso)}`
}

export function formatNumber(value: number) {
  return Math.round(value).toLocaleString('en-IN')
}

export function withUnit(value: number | null, unit: string, digits = 1) {
  if (value === null) return '—'
  return `${value.toFixed(digits)} ${unit}`
}

// "Sentinel-2", "Landsat" from Earth Search collection ids
export function missionName(collection: string) {
  if (collection.startsWith('sentinel-2')) return 'Sentinel-2'
  if (collection.startsWith('landsat')) return 'Landsat'
  return collection
}
