import { useMemo } from 'react'
import type { Lab } from './lab'
import { defaults, sliders } from '../motion/settings'
import { analyze, quality } from '../motion/compare'
export const modes = ['A', 'B', 'C'] as const
export function Controls({ lab: l }: { lab: Lab }) {
  const p = l.params
  return (
    <section className="controls">
      <h3>
        控制模式 <small>{p.assist ? '辅助已开' : '原始实验'}</small>
      </h3>
      <fieldset disabled={l.recording}>
        <div className="modes">
          {modes.map((mode, i) => (
            <button
              className={p.mode === mode ? 'selected' : ''}
              key={mode}
              onClick={() => l.change({ ...p, mode })}
            >
              <b>{mode}</b>
              {['短时位移', '朝向控制', '分区控制'][i]}
            </button>
          ))}
        </div>
        <p>
          {
            [
              '固定朝向横移 30 cm，停留 5 秒后移回中央。',
              '左右偏转 35° 到达边界，纯平移应基本不动。',
              '识别起步和制动，停稳后移动一格或两格。',
            ][modes.indexOf(p.mode)]
          }
        </p>
        <h3>
          参数调整
          <button className="link" onClick={() => l.change({ ...defaults })}>
            恢复默认
          </button>
        </h3>
        {(Object.keys(sliders) as (keyof typeof sliders)[]).map((k) => {
          const [name, min, max, step] = sliders[k]
          return (
            <label className="slider" key={k}>
              {name}
              <output>{p[k]}</output>
              <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={p[k]}
                onChange={(e) =>
                  l.change({ ...p, [k]: Number(e.target.value) })
                }
              />
            </label>
          )
        })}
        <label>
          <input
            type="checkbox"
            checked={p.assist}
            onChange={(e) => l.change({ ...p, assist: e.target.checked })}
          />{' '}
          辅助体验 · 自动回中
        </label>
      </fieldset>
      <small>更改模式或参数会重新校准或从头重播。</small>
    </section>
  )
}
export function Compare({ lab: l }: { lab: Lab }) {
  const rows = useMemo(
    () =>
      l.data && !l.recording
        ? modes.map((mode) => analyze(l.data!, { ...l.params, mode }))
        : [],
    [l.data, l.params, l.recording],
  )
  const percent = (n: number | null) =>
    n === null ? '—' : (n * 100).toFixed(1)
  if (!rows.length) return null
  return (
    <section>
      <h3>
        整段对比{' '}
        <small>
          {l.data?.source} · {l.params.assist ? '辅助回中' : '无辅助'} ·
          当前参数
        </small>
      </h3>
      <table>
        <thead>
          <tr>
            <th>模式</th>
            <th>停住 %</th>
            <th>停留漂移</th>
            <th>归位误差</th>
            <th>峰值 %</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>{modes[i]}</td>
              <td>{percent(r.side)}</td>
              <td>{percent(r.drift)}</td>
              <td>{percent(r.home)}</td>
              <td>{percent(r.peak)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <small>
        显示最后一轮，漂移与误差单位为百分点。使用「停住」「开始回程」「已归位」标记。A
        停住时估算 {percent(rows[0].meters)} cm。
      </small>
      {rows.some((r) => r.invalid > 0) && (
        <p>存在缺失信号或长间隔，结果仅供排查。</p>
      )}
      {!!l.data?.stats.length && <p>{quality(l.data)}</p>}
      {rows[0].trials.length > 0 && (
        <details>
          <summary>各轮归位与停留</summary>
          {rows.map((r, i) => (
            <p key={i}>
              {modes[i]} ·{' '}
              {r.trials
                .map(
                  (trial, j) =>
                    '第 ' +
                    (j + 1) +
                    ' 次 归位误差 ' +
                    percent(trial.home) +
                    ' / 停留 ' +
                    (trial.holdMs === null
                      ? '—'
                      : (trial.holdMs / 1000).toFixed(2)) +
                    ' s / 漂移 ' +
                    percent(trial.drift),
                )
                .join('，')}
            </p>
          ))}
        </details>
      )}
    </section>
  )
}
