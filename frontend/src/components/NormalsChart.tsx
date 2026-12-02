import type { ClimateHistoryPoint } from '../api'

type Props = {
  history: ClimateHistoryPoint[]
  currentMonth: number
}

const WIDTH = 640
const HEIGHT = 250
const PAD = { top: 30, right: 46, bottom: 30, left: 46 }

// Monthly rainfall as bars (left axis, mm) and mean temperature as a line (right axis, °C).
export function NormalsChart({ history, currentMonth }: Props) {
  const innerWidth = WIDTH - PAD.left - PAD.right
  const innerHeight = HEIGHT - PAD.top - PAD.bottom
  const slot = innerWidth / history.length

  const rain = history.map((point) => point.rainfall ?? 0)
  const temps = history.map((point) => point.temperature ?? 0)

  const rawMax = Math.max(...rain, 10)
  const rainStep = [10, 20, 25, 50, 100, 200, 250, 500].find((step) => rawMax / step <= 5) ?? 1000
  const rainMax = Math.ceil(rawMax / rainStep) * rainStep
  const rainTicks = Array.from({ length: rainMax / rainStep + 1 }, (_, index) => index * rainStep)
  const tempMin = Math.floor(Math.min(...temps) / 5) * 5
  const tempMax = Math.ceil(Math.max(...temps) / 5) * 5
  const tempSpan = Math.max(5, tempMax - tempMin)

  const yRain = (value: number) => PAD.top + innerHeight - (value / rainMax) * innerHeight
  const yTemp = (value: number) => PAD.top + innerHeight - ((value - tempMin) / tempSpan) * innerHeight
  const xMid = (index: number) => PAD.left + slot * index + slot / 2

  const tempPath = temps.map((value, index) => `${index === 0 ? 'M' : 'L'}${xMid(index).toFixed(1)},${yTemp(value).toFixed(1)}`).join(' ')
  const tempTicks = Array.from({ length: tempSpan / 5 + 1 }, (_, index) => tempMin + index * 5)

  const description = history
    .map((point) => `${point.label}: ${point.rainfall ?? '?'} mm, ${point.temperature ?? '?'} °C`)
    .join('; ')

  return (
    <svg className="normals-chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-labelledby="normals-title normals-desc">
      <title id="normals-title">Monthly rainfall and temperature, long-term averages</title>
      <desc id="normals-desc">{description}</desc>

      {rainTicks.map((tick) => (
        <g key={`r${tick}`}>
          <line x1={PAD.left} x2={WIDTH - PAD.right} y1={yRain(tick)} y2={yRain(tick)} className="grid" />
          <text x={PAD.left - 8} y={yRain(tick) + 4} textAnchor="end" className="tick">
            {Math.round(tick)}
          </text>
        </g>
      ))}
      {tempTicks.map((tick) => (
        <text key={`t${tick}`} x={WIDTH - PAD.right + 8} y={yTemp(tick) + 4} className="tick tick-temp">
          {tick}°
        </text>
      ))}

      {rain.map((value, index) => {
        const barWidth = slot * 0.62
        return (
          <rect
            key={history[index].label}
            x={xMid(index) - barWidth / 2}
            y={yRain(value)}
            width={barWidth}
            height={Math.max(0, PAD.top + innerHeight - yRain(value))}
            className={index === currentMonth ? 'bar bar-now' : 'bar'}
          />
        )
      })}

      <path d={tempPath} className="temp-line" />
      {temps.map((value, index) => (
        <circle key={`c${index}`} cx={xMid(index)} cy={yTemp(value)} r={index === currentMonth ? 4 : 2.5} className="temp-dot" />
      ))}

      {history.map((point, index) => (
        <text
          key={`m${point.label}`}
          x={xMid(index)}
          y={HEIGHT - 10}
          textAnchor="middle"
          className={index === currentMonth ? 'month month-now' : 'month'}
        >
          {point.label}
        </text>
      ))}

      <text x={PAD.left - 8} y={12} textAnchor="end" className="axis-label">
        mm
      </text>
      <text x={WIDTH - PAD.right + 8} y={12} className="axis-label">
        °C
      </text>
    </svg>
  )
}
