# TerraScope

Type a place in India (or any `lat, lon`) and get one page with a satellite map, current weather,
long-term climate, an estimated land-cover class, crops that suit the current month, and past hazards nearby.
Everything comes from free public data that needs no API key.

Live: https://terrascope-india.vercel.app (try `/?q=Kurukshetra` or `/?q=Delhi`)

## Structure

```text
frontend/  React + Vite + TypeScript dashboard (Leaflet map, SVG chart)
backend/   Node.js + Express + TypeScript API, Prisma for the optional PostgreSQL database
api/       Vercel entry point that serves the compiled Express app as one function
```

## Run it locally

```bash
npm run install:all
cp backend/.env.example backend/.env      # Windows: copy
npm run dev:backend                       # API on http://127.0.0.1:4000
npm run dev:frontend                      # dashboard on http://127.0.0.1:5173, /api is proxied
```

Leave `DATABASE_URL` empty to run without PostgreSQL. Reports are then cached in memory for 60 minutes.
With a database, Prisma also stores every location, reading, scene, classification, crop score and hazard.

## Main API

```text
GET  /api/health
GET  /api/report?query=Kurukshetra        everything below in one response
GET  /api/geocode?query=Delhi
GET  /api/locations
POST /api/locations
GET  /api/satellite?lat=29.97&lon=76.88
GET  /api/climate?lat=29.97&lon=76.88
GET  /api/classification?lat=29.97&lon=76.88
GET  /api/farming?lat=29.97&lon=76.88
GET  /api/disasters?lat=29.97&lon=76.88
```

## Data sources

| What | Source | Fallback |
| --- | --- | --- |
| Place search | Open-Meteo Geocoding | OpenStreetMap Nominatim; Delhi and Kurukshetra are built in |
| Weather now | Open-Meteo Forecast | MET Norway |
| Climate normals (used by the land and crop rules) | NASA POWER monthly climatology | Saved copy for Delhi and Kurukshetra, then a rough estimate |
| Elevation | Open-Meteo Elevation | Built in for Delhi and Kurukshetra |
| Satellite | NASA GIBS (MODIS daily image), Element 84 Earth Search STAC (Sentinel-2, Landsat) | Map still shows the basemap |
| Hazards | USGS earthquakes, NASA EONET, GDACS, plus a short hand-made list for north India | Hand-made list only |
| Map tiles | Sentinel-2 cloudless by EOX, OpenStreetMap | |

When a source fails, the report still comes back and says which part used a fallback.

## Deploy

The repo deploys to Vercel as one project: `vercel.json` builds both apps, serves `frontend/dist`
as static files and rewrites `/api/*` to the Express function in `api/index.js` (region `bom1`, Mumbai).
`render.yaml` is kept for running the API on Render instead.

## Checks

```bash
npm test          # 20 backend tests (Vitest + Supertest, external APIs mocked)
npm run build     # type-checks and builds backend and frontend
```
