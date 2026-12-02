import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef } from 'react'
import type { Disaster } from '../api'
import { formatDate } from '../format'

type Props = {
  name: string
  latitude: number
  longitude: number
  disasters: Disaster[]
  gibsTileTemplate: string
  gibsDate: string
  focus: { latitude: number; longitude: number; key: string } | null
}

const SEVERITY_COLOURS = { High: '#a1261b', Medium: '#b5630a', Low: '#5b6660' }

export function MapView({ name, latitude, longitude, disasters, gibsTileTemplate, gibsDate, focus }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const markersRef = useRef<L.LayerGroup | null>(null)
  const gibsRef = useRef<L.TileLayer | null>(null)
  const controlRef = useRef<L.Control.Layers | null>(null)
  const popupsRef = useRef(new Map<string, L.CircleMarker>())

  // Create the map once.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    const narrow = window.matchMedia('(max-width: 600px)').matches
    const map = L.map(containerRef.current, {
      // Page scroll shouldn't zoom the map by accident; zoom with the buttons or pinch.
      scrollWheelZoom: false,
      worldCopyJump: true,
    })
    map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noreferrer">Leaflet</a>')

    const satellite = L.tileLayer(
      'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg',
      {
        maxZoom: 17,
        maxNativeZoom: 15,
        attribution:
          '<a href="https://s2maps.eu" target="_blank" rel="noreferrer">Sentinel-2 cloudless 2021</a> by EOX (contains modified Copernicus Sentinel data)',
      },
    )
    const streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    })

    satellite.addTo(map)
    controlRef.current = L.control
      // On a phone the open layer list would cover half the map, so it starts folded there.
      .layers({ 'Satellite (Sentinel-2)': satellite, 'Streets (OpenStreetMap)': streets }, {}, { collapsed: narrow })
      .addTo(map)
    L.control.scale({ imperial: false }).addTo(map)
    markersRef.current = L.layerGroup().addTo(map)
    mapRef.current = map

    return () => {
      map.remove()
      mapRef.current = null
    }
  }, [])

  // NASA's daily image changes with the date the backend picked, so swap that layer when it does.
  useEffect(() => {
    const map = mapRef.current
    const control = controlRef.current
    if (!map || !control) return

    if (gibsRef.current) {
      control.removeLayer(gibsRef.current)
      gibsRef.current.remove()
    }
    const gibs = L.tileLayer(gibsTileTemplate, {
      maxZoom: 17,
      maxNativeZoom: 9,
      attribution: 'NASA GIBS (MODIS Terra)',
    })
    control.addOverlay(gibs, `NASA daily image, ${formatDate(gibsDate)}`)
    gibsRef.current = gibs
  }, [gibsTileTemplate, gibsDate])

  // Re-centre and redraw markers for each new report.
  useEffect(() => {
    const map = mapRef.current
    const markers = markersRef.current
    if (!map || !markers) return

    markers.clearLayers()
    popupsRef.current.clear()

    disasters.forEach((event) => {
      if (event.latitude === undefined || event.longitude === undefined) return
      const marker = L.circleMarker([event.latitude, event.longitude], {
        radius: 6,
        color: '#ffffff',
        weight: 1.5,
        fillColor: SEVERITY_COLOURS[event.severity],
        fillOpacity: 0.95,
      }).bindPopup(
        `<strong>${escapeHtml(event.name)}</strong><br>${escapeHtml(event.type)}${event.year ? `, ${event.year}` : ''}` +
          `${event.distanceKm !== undefined ? `<br>${event.distanceKm} km away` : ''}<br><span class="popup-source">${escapeHtml(event.source)}</span>`,
      )
      marker.addTo(markers)
      popupsRef.current.set(hazardKey(event), marker)
    })

    L.circleMarker([latitude, longitude], {
      radius: 8,
      color: '#ffffff',
      weight: 2.5,
      fillColor: '#1f6b45',
      fillOpacity: 1,
    })
      .bindTooltip(name, { direction: 'top', offset: [0, -8] })
      .addTo(markers)

    map.setView([latitude, longitude], 11)
  }, [name, latitude, longitude, disasters])

  // A click on a row in the hazard table flies here.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !focus) return
    map.flyTo([focus.latitude, focus.longitude], 8, { duration: 0.8 })
    popupsRef.current.get(focus.key)?.openPopup()
  }, [focus])

  return <div ref={containerRef} className="map" role="region" aria-label={`Map of ${name}`} />
}

export function hazardKey(event: Disaster) {
  return `${event.source}|${event.name}|${event.year ?? ''}|${event.latitude ?? ''}|${event.longitude ?? ''}`
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}
