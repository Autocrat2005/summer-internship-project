# Frontend

React + Vite + TypeScript dashboard for TerraScope.

```bash
npm run dev      # http://127.0.0.1:5173, proxies /api to the backend on port 4000
npm run build
npm run preview
```

The API address defaults to `/api` on the same origin. Set `VITE_API_BASE_URL` only if the API lives
somewhere else (for example a separate Render service).

- `src/App.tsx`: page layout, search, `?q=` links
- `src/components/MapView.tsx`: Leaflet map (Sentinel-2 cloudless, OpenStreetMap, NASA GIBS daily layer)
- `src/components/NormalsChart.tsx`: monthly rainfall and temperature chart drawn as SVG
