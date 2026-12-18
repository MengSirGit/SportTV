import type { Point } from './lab'
export function Chart({ points }: { points: Point[] }) {
  const end = points.at(-1)?.t ?? 0
  return (
    <div className="chart">
      <div>
        <span>横向加速度</span>
        <span>速度</span>
        <span>位置</span>
        <small>最近 5 秒</small>
      </div>
      <svg viewBox="0 0 600 92" preserveAspectRatio="none">
        <path
          d="M0 46H600 M120 0V92 M240 0V92 M360 0V92 M480 0V92"
          stroke="#293542"
        />
        {(['a', 'v', 'x'] as const).map((k, i) => (
          <path
            key={k}
            fill="none"
            stroke={['#ff916f', '#ab9bff', '#4ee3bd'][i]}
            strokeWidth="1.8"
            d={points
              .map((p, j) =>
                p[k] === null
                  ? ''
                  : (!j ||
                    points[j - 1][k] === null ||
                    p.t - points[j - 1].t > 100
                      ? 'M'
                      : 'L') +
                    (600 - (end - p.t) * 0.12).toFixed(1) +
                    ' ' +
                    (
                      46 - Math.max(-44, Math.min(44, p[k]! * [7, 40, 40][i]))
                    ).toFixed(1),
              )
              .join(' ')}
          />
        ))}
      </svg>
    </div>
  )
}
