import { useCallback, useEffect, useRef, useState } from 'react'
import { getReport, type DashboardReport, type Disaster } from './api'
import { MapView, hazardKey } from './components/MapView'
import { NormalsChart } from './components/NormalsChart'
import {
  WORLDCOVER_COLOURS,
  formatCoordinates,
  formatDate,
  formatDateTime,
  formatNumber,
  formatTime,
  missionName,
  withUnit,
} from './format'

const DEFAULT_PLACE = 'Kurukshetra'
const EXAMPLES = ['Kurukshetra', 'Delhi', '26.8, 83.4']
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

type Focus = { latitude: number; longitude: number; key: string }

function queryFromUrl() {
  return new URLSearchParams(window.location.search).get('q')?.trim() || DEFAULT_PLACE
}

function App() {
  const [query, setQuery] = useState(queryFromUrl)
  const [report, setReport] = useState<DashboardReport | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<{ query: string; message: string } | null>(null)
  const [focus, setFocus] = useState<Focus | null>(null)
  const controllerRef = useRef<AbortController | null>(null)

  const load = useCallback(async (place: string) => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setPending(place)
    setError(null)

    try {
      const next = await getReport(place, controller.signal)
      setReport(next)
      setFocus(null)
      document.title = `${next.location.name} · TerraScope`
    } catch (err) {
      if (controller.signal.aborted) return
      setError({ query: place, message: err instanceof Error ? err.message : 'Something went wrong' })
    } finally {
      if (controllerRef.current === controller) setPending(null)
    }
  }, [])

  // The place comes from ?q= so a link like /?q=Delhi opens straight to Delhi.
  useEffect(() => {
    void load(queryFromUrl())

    const onPopState = () => {
      const place = queryFromUrl()
      setQuery(place)
      void load(place)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [load])

  function search(place: string) {
    const trimmed = place.trim()
    if (!trimmed) return
    setQuery(trimmed)
    const url = new URL(window.location.href)
    url.searchParams.set('q', trimmed)
    window.history.pushState(null, '', url)
    void load(trimmed)
  }

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <a
            className="wordmark"
            href="/"
            onClick={(event) => {
              event.preventDefault()
              search(DEFAULT_PLACE)
            }}
          >
            TerraScope
          </a>
          <form
            className="search"
            role="search"
            onSubmit={(event) => {
              event.preventDefault()
              search(query)
            }}
          >
            <label htmlFor="place" className="visually-hidden">
              Place name or coordinates
            </label>
            <input
              id="place"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Place name, or lat, lon"
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" disabled={pending !== null}>
              {pending ? 'Looking…' : 'Look up'}
            </button>
          </form>
          <p className="examples">
            Try{' '}
            {EXAMPLES.map((example, index) => (
              <span key={example}>
                {index > 0 && (index === EXAMPLES.length - 1 ? ' or ' : ', ')}
                <a
                  href={`?q=${encodeURIComponent(example)}`}
                  onClick={(event) => {
                    event.preventDefault()
                    search(example)
                  }}
                >
                  {example}
                </a>
              </span>
            ))}
          </p>
        </div>
      </header>

      <main className="page">
        <p className="visually-hidden" role="status" aria-live="polite">
          {pending ? `Looking up ${pending}…` : ''}
        </p>

        {error && (
          <div className="error" role="alert">
            <p>
              <strong>Couldn't look up “{error.query}”.</strong> {error.message.replace(/\.$/, '')}.
            </p>
            <p>
              Check the spelling, or type coordinates such as <code>29.97, 76.88</code>.
            </p>
          </div>
        )}

        {report ? (
          <Report report={report} busy={pending !== null} focus={focus} onFocus={setFocus} />
        ) : (
          !error && <p className="first-load">Loading {query}…</p>
        )}
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <p>
            TerraScope is a summer internship project by Yash Shukla and Lokesh (2026).{' '}
            <a href="https://github.com/Autocrat2005/summer-internship-project">Source code on GitHub</a>.
          </p>
          <p className="credits">
            Data from Open-Meteo, MET Norway, NASA POWER, NASA GIBS, Element 84 Earth Search (Copernicus Sentinel-2,
            USGS Landsat), NASA EONET, USGS and GDACS. Land-cover classes follow ESA WorldCover. Maps © OpenStreetMap
            contributors and Sentinel-2 cloudless by EOX.
          </p>
        </div>
      </footer>
    </>
  )
}

function Report({
  report,
  busy,
  focus,
  onFocus,
}: {
  report: DashboardReport
  busy: boolean
  focus: Focus | null
  onFocus: (focus: Focus) => void
}) {
  const { location, classification: land, climate, farming, disasters, satellite } = report
  const where = [location.adminRegion, location.country].filter(Boolean).join(', ')
  const elevation = land.elevationMeters ?? location.elevation ?? null

  return (
    <div className={busy ? 'report is-busy' : 'report'}>
      <section className="overview">
        <div className="map-wrap">
          <MapView
            name={location.name}
            latitude={location.latitude}
            longitude={location.longitude}
            disasters={disasters}
            gibsTileTemplate={satellite.gibs.tileTemplate}
            gibsDate={satellite.imageDate}
            focus={focus}
          />
        </div>

        <div className="summary">
          <h1>{location.name}</h1>
          <p className="where">
            {where && <>{where} · </>}
            <span className="coords">{formatCoordinates(location.latitude, location.longitude)}</span>
            {elevation !== null && <> · {formatNumber(elevation)} m above sea level</>}
          </p>
          <p className="lede">
            {report.explanation.summary} {report.explanation.farming} {report.explanation.disaster}
          </p>

          <dl className="facts">
            <div>
              <dt>Land cover</dt>
              <dd>
                <span
                  className="swatch"
                  style={{ background: WORLDCOVER_COLOURS[land.landCoverCode] ?? '#ccc' }}
                  aria-hidden="true"
                />
                {land.landCoverLabel} <span className="muted">ESA class {land.landCoverCode}</span>
              </dd>
            </div>
            <div>
              <dt>Terrain</dt>
              <dd>{land.regionType}</dd>
            </div>
            <div>
              <dt>Setting</dt>
              <dd>{land.urbanRural}</dd>
            </div>
            <div>
              <dt>Greenness</dt>
              <dd>
                NDVI about {land.ndviProxy.toFixed(2)} <span className="muted">estimated, not measured</span>
              </dd>
            </div>
            <div>
              <dt>Confidence</dt>
              <dd>{land.confidence}%</dd>
            </div>
          </dl>

          <p className="stamp">
            {report.cached ? 'From cache, first generated ' : 'Generated '}
            {formatDateTime(report.generatedAt)}
          </p>
        </div>
      </section>

      {report.warnings.length > 0 && (
        <aside className="notes" aria-label="Data notes">
          <p>Some of this report comes from a fallback:</p>
          <ul>
            {report.warnings.map((warning) => (
              <li key={`${warning.service}-${warning.message}`}>{warning.message}</li>
            ))}
          </ul>
        </aside>
      )}

      <section className="two-col">
        <WeatherNow climate={climate} />
        <ClimateYear climate={climate} />
      </section>

      <Crops farming={farming} urbanPlace={land.urbanRural === 'Urban' ? location.name : null} />
      <Hazards disasters={disasters} onFocus={onFocus} />
      <Scenes scenes={satellite.scenes} />
      <RawResponse report={report} />
    </div>
  )
}

function WeatherNow({ climate }: { climate: DashboardReport['climate'] }) {
  const { normals } = climate

  if (!climate.currentSource || climate.temperature === null) {
    return (
      <div className="panel">
        <h2>Weather now</h2>
        <p>
          No live reading at the moment: Open-Meteo and MET Norway both failed to answer. The rest of the report uses
          long-term averages, so it still works.
        </p>
      </div>
    )
  }

  return (
    <div className="panel">
      <h2>Weather now</h2>
      <p className="reading">{climate.temperature.toFixed(1)} °C</p>
      <table className="kv">
        <tbody>
          <tr>
            <th scope="row">Humidity</th>
            <td>{withUnit(climate.humidity, '%', 0)}</td>
          </tr>
          <tr>
            <th scope="row">Wind</th>
            <td>{withUnit(climate.windSpeed, 'km/h')}</td>
          </tr>
          <tr>
            <th scope="row">Pressure</th>
            <td>{withUnit(climate.pressure, 'hPa', 0)}</td>
          </tr>
          <tr>
            <th scope="row">Rain, last hour</th>
            <td>{withUnit(climate.precipitation, 'mm')}</td>
          </tr>
        </tbody>
      </table>
      {climate.anomaly !== null && (
        <p>
          {Math.abs(climate.anomaly) < 0.5
            ? `Close to the ${normals.month} average of ${normals.monthTemperature} °C.`
            : `${Math.abs(climate.anomaly).toFixed(1)} °C ${climate.anomaly > 0 ? 'above' : 'below'} the ${normals.month} average of ${normals.monthTemperature} °C (an average that includes nights).`}
        </p>
      )}
      <p className="source">
        {climate.currentSource}
        {climate.observedAt && `, ${formatTime(climate.observedAt)}`}
      </p>
    </div>
  )
}

function ClimateYear({ climate }: { climate: DashboardReport['climate'] }) {
  const { normals, history } = climate
  const monthIndex = Math.max(0, MONTHS.indexOf(normals.month))
  const monsoonRain = history.slice(5, 9).reduce((sum, point) => sum + (point.rainfall ?? 0), 0)
  const monsoonShare = normals.annualRainfall > 0 ? Math.round((monsoonRain / normals.annualRainfall) * 100) : 0

  return (
    <div className="panel">
      <h2>Climate through the year</h2>
      <NormalsChart history={history} currentMonth={monthIndex} />
      <p className="legend">
        <span className="key key-rain" aria-hidden="true" />
        Rain per month
        <span className="key key-temp" aria-hidden="true" />
        Average temperature
      </p>
      <p>
        About {formatNumber(normals.annualRainfall)} mm of rain in a normal year, {monsoonShare}% of it from June to
        September. The yearly average temperature is {normals.annualMeanTemperature} °C.
      </p>
      <p className="source">
        {normals.source === 'NASA POWER' ? 'NASA POWER long-term monthly averages' : normals.source}
      </p>
    </div>
  )
}

function Crops({ farming, urbanPlace }: { farming: DashboardReport['farming']; urbanPlace: string | null }) {
  return (
    <section className="section">
      <div className="section-head">
        <h2>Crops for {farming.month}</h2>
        <p className="section-note">
          Scored against this month's average temperature and humidity and the yearly rainfall. Irrigation isn't
          counted, so read it as a rough guide.
        </p>
      </div>
      {urbanPlace && (
        <p className="urban-note">Most of {urbanPlace} is built-up, so these scores describe the farmland around it.</p>
      )}

      {farming.recommendations.length === 0 ? (
        <p>No crops could be scored for this place.</p>
      ) : (
        <div className="table-scroll">
          <table className="crops">
            <thead>
              <tr>
                <th scope="col">Crop</th>
                <th scope="col">Season</th>
                <th scope="col">Score</th>
                <th scope="col">Why</th>
              </tr>
            </thead>
            <tbody>
              {farming.recommendations.map((crop) => (
                <tr key={crop.cropName}>
                  <th scope="row">{crop.cropName}</th>
                  <td>{crop.season}</td>
                  <td className="score-cell">
                    <span className="score">{crop.score}</span>
                    <span className="meter" aria-hidden="true">
                      <span
                        className={crop.score >= 70 ? 'ok' : crop.score >= 50 ? 'meh' : 'low'}
                        style={{ width: `${crop.score}%` }}
                      />
                    </span>
                  </td>
                  <td>
                    <ul className="reasons">
                      {crop.reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function Hazards({ disasters, onFocus }: { disasters: Disaster[]; onFocus: (focus: Focus) => void }) {
  function show(event: Disaster) {
    if (event.latitude === undefined || event.longitude === undefined) return
    onFocus({ latitude: event.latitude, longitude: event.longitude, key: hazardKey(event) })
    document.querySelector('.map')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  return (
    <section className="section">
      <div className="section-head">
        <h2>Past hazards nearby</h2>
        <p className="section-note">Nearest first. Click a row to find it on the map.</p>
      </div>

      {disasters.length === 0 ? (
        <p>Nothing recorded nearby in the sources we check.</p>
      ) : (
        <div className="table-scroll">
          <table className="hazards">
            <thead>
              <tr>
                <th scope="col">Year</th>
                <th scope="col">Event</th>
                <th scope="col">Type</th>
                <th scope="col" className="num">
                  Distance
                </th>
                <th scope="col">Severity</th>
                <th scope="col">Source</th>
              </tr>
            </thead>
            <tbody>
              {disasters.map((event) => {
                const onMap = event.latitude !== undefined && event.longitude !== undefined
                return (
                  <tr
                    key={hazardKey(event)}
                    className={onMap ? 'clickable' : undefined}
                    tabIndex={onMap ? 0 : undefined}
                    onClick={onMap ? () => show(event) : undefined}
                    onKeyDown={(key) => {
                      if (onMap && (key.key === 'Enter' || key.key === ' ')) {
                        key.preventDefault()
                        show(event)
                      }
                    }}
                  >
                    <td>{event.year ?? '—'}</td>
                    <td>
                      <span className="event-name">{event.name}</span>
                      <span className="event-reason">{event.reason}</span>
                    </td>
                    <td>{event.type}</td>
                    <td className="num">{event.distanceKm !== undefined ? `${formatNumber(event.distanceKm)} km` : '—'}</td>
                    <td>
                      <span className={`sev sev-${event.severity.toLowerCase()}`}>{event.severity}</span>
                    </td>
                    <td className="muted">{event.source === 'Seeded India MVP dataset' ? 'Our records' : event.source}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="source">
        “Our records” is a short list of past floods and droughts in north India that we added by hand (within 350 km).
        The rest is live: USGS earthquakes of magnitude 4.5 or more (500 km, last 6 years), NASA EONET (600 km) and
        GDACS alerts (700 km, last 12 months).
      </p>
    </section>
  )
}

function Scenes({ scenes }: { scenes: DashboardReport['satellite']['scenes'] }) {
  const withPreview = scenes.filter((scene) => scene.previewUrl)
  const hidden = scenes.length - withPreview.length

  return (
    <section className="section">
      <div className="section-head">
        <h2>Recent clear satellite passes</h2>
        <p className="section-note">Newest first, under 45% cloud, from the Earth Search catalogue.</p>
      </div>

      {withPreview.length === 0 ? (
        <p>No recent clear Sentinel-2 image covers this point.</p>
      ) : (
        <ul className="scenes">
          {withPreview.map((scene) => (
            <li key={scene.sceneId ?? scene.previewUrl}>
              <figure>
                <a href={scene.previewUrl} target="_blank" rel="noreferrer">
                  <img
                    src={scene.previewUrl}
                    alt={`${missionName(scene.collection)} image${scene.acquisitionDate ? ` from ${formatDate(scene.acquisitionDate)}` : ''}`}
                    loading="lazy"
                    width={160}
                    height={160}
                  />
                </a>
                <figcaption>
                  {missionName(scene.collection)}
                  {scene.acquisitionDate && `, ${formatDate(scene.acquisitionDate)}`}
                  <br />
                  <span className="muted">
                    {scene.cloudCover !== undefined ? `${scene.cloudCover < 1 ? '<1' : Math.round(scene.cloudCover)}% cloud` : ''}
                  </span>
                </figcaption>
              </figure>
            </li>
          ))}
        </ul>
      )}

      <p className="source">
        Each thumbnail is a whole Sentinel-2 tile (about 110 km across), not just this spot.
        {hidden > 0 &&
          ` ${hidden} Landsat ${hidden === 1 ? 'pass was' : 'passes were'} also found, but USGS only shows those previews to logged-in users.`}
      </p>
    </section>
  )
}

function RawResponse({ report }: { report: DashboardReport }) {
  const [mode, setMode] = useState<'compact' | 'full'>('compact')
  const payload = mode === 'compact' ? compactReport(report) : report

  return (
    <details className="raw">
      <summary>API response (JSON)</summary>
      <div className="raw-tools">
        <span>Show</span>
        <button type="button" aria-pressed={mode === 'compact'} onClick={() => setMode('compact')}>
          main fields
        </button>
        <button type="button" aria-pressed={mode === 'full'} onClick={() => setMode('full')}>
          everything
        </button>
        <a href={`/api/report?query=${encodeURIComponent(report.query)}`} target="_blank" rel="noreferrer">
          open /api/report in a new tab
        </a>
      </div>
      <pre>{JSON.stringify(payload, null, 2)}</pre>
    </details>
  )
}

function compactReport(report: DashboardReport) {
  return {
    location: report.location.name,
    coordinates: [report.location.latitude, report.location.longitude],
    landCover: report.classification.landCoverLabel,
    region: report.classification.regionType,
    temperatureNow: report.climate.temperature,
    annualRainfallMm: report.climate.normals.annualRainfall,
    topCrops: report.farming.recommendations.map((crop) => `${crop.cropName} (${crop.score})`),
    nearestHazards: report.disasters.slice(0, 3).map((event) => event.name),
    warnings: report.warnings,
    cached: report.cached,
  }
}

export default App
