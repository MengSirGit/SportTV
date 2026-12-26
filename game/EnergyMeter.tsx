import type { Drill } from './drill'
import './energy.css'

export function EnergyMeter({
  drill,
  manual,
}: {
  drill: Drill
  manual: boolean
}) {
  const fired = drill.phase === 'return' && drill.impact?.smash
  const ready = drill.charged
  return (
    <div
      className="energy"
      data-state={fired ? 'smash' : ready ? 'ready' : 'charging'}
    >
      <svg viewBox="0 0 64 72" aria-hidden="true">
        <path
          d="M41 9 60 27 48 56 19 63 4 43 14 16Z"
          fill="#0a285a"
          stroke="currentColor"
          strokeWidth="3"
        />
        <path
          d="M33 5 54 2 37 28 53 25 15 70 25 41 10 44Z"
          fill="#ffad15"
          stroke="#6d350d"
          strokeLinejoin="round"
          strokeWidth="5"
        />
        <path
          d="M33 5 54 2 37 28 53 25 15 70 25 41 10 44Z"
          fill="#ffbc24"
          stroke="#fff9bf"
          strokeLinejoin="round"
          strokeWidth="2.5"
        />
        <path d="M33 6 52 3 35 29 12 42Z" fill="#ffed64" />
      </svg>
      <div className="energy-label">
        <strong>{fired ? '雷霆扣杀' : ready ? '必杀就绪' : '必杀能量'}</strong>
        <span>
          {fired
            ? '释放！'
            : ready
              ? manual
                ? 'Shift + 空格'
                : '快挥释放'
              : drill.energy + '%'}
        </span>
      </div>
      <div
        className="energy-track"
        role="meter"
        aria-label="必杀能量"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={drill.energy}
      >
        <div key={drill.smashes} style={{ width: drill.energy + '%' }} />
      </div>
    </div>
  )
}
