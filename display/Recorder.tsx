import { marks, decode } from '../replay/tape'
import { armDemo, scenarios } from '../replay/sim'
import type { Lab } from './lab'
export function Recorder({ lab: l }: { lab: Lab }) {
  const data = l.data
  const arm = l.params.mode === 'arm'
  return (
    <section className="rec">
      <h3>
        实验录制{' '}
        <small>
          {data?.source} {l.player && l.player.index + ' / '}
          {data?.samples.length ?? 0} 帧{' '}
          {data?.params.assist ? ' · 含辅助' : ''}
        </small>
      </h3>
      <div className="row">
        <button
          className="primary"
          disabled={l.source !== '真机' || !l.active}
          onClick={() => (l.recording ? l.stop() : l.record())}
        >
          {l.recording ? '结束录制' : '开始录制'}
        </button>
        {l.recording ? (
          l.guide ? (
            <span>向导自动标记 · 动作结束后自动停止</span>
          ) : (
            marks.map((name) => (
              <button key={name} onClick={() => l.marker(name)}>
                {name}
              </button>
            ))
          )
        ) : (
          <>
            {!arm &&
              l.active &&
              l.source === '真机' &&
              [1, -1].map((d) => (
                <button
                  key={d}
                  disabled={l.params.assist || l.params.mode === 'B'}
                  onClick={() => l.record(d)}
                >
                  {d > 0 ? '右移' : '左移'} 30 cm 向导
                </button>
              ))}
            <button
              disabled={!data?.samples.length}
              onClick={() => {
                const a = document.createElement('a')
                a.download =
                  'SportTV-' + data?.source + '-' + Date.now() + '.json'
                a.href = URL.createObjectURL(
                  new Blob([JSON.stringify(data)], {
                    type: 'application/json',
                  }),
                )
                a.click()
                setTimeout(() => URL.revokeObjectURL(a.href), 2000)
              }}
            >
              导出 JSON
            </button>
            <label className="btn">
              导入 JSON
              <input
                hidden
                type="file"
                accept=".json"
                onChange={async (e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (!f) return
                  try {
                    if (f.size > 48 * 1024 * 1024) throw Error()
                    const loaded = decode(await f.text())
                    l.play(loaded, '回放', !arm || loaded.params.mode === 'arm')
                  } catch {
                    l.error = '录制无效或超过 48 MB，请选择原始 JSON 文件'
                  }
                }}
              />
            </label>
            <button
              disabled={!data?.samples.length}
              onClick={() => l.play(data!, '回放', true)}
            >
              原参数回放
            </button>
            <button
              disabled={!data?.samples.length}
              onClick={() => l.play(data!)}
            >
              从头重播
            </button>
            {l.player && (
              <button
                disabled={l.player.index === data?.samples.length}
                onClick={() => (l.playing = !l.playing)}
              >
                {l.playing ? '暂停回放' : '继续回放'}
              </button>
            )}
          </>
        )}
      </div>
      {!l.recording && (
        <div className="row">
          {arm ? (
            <span>{scenarios[armDemo]}</span>
          ) : (
            <select
              aria-label="模拟动作"
              value={l.sim}
              onChange={(e) => (l.sim = Number(e.target.value))}
            >
              {scenarios.map(
                (name, i) =>
                  i !== armDemo && (
                    <option key={i} value={i}>
                      {name}
                    </option>
                  ),
              )}
            </select>
          )}
          <button
            onClick={() =>
              l.simulate(l.params.mode === 'arm' ? armDemo : l.sim)
            }
          >
            运行模拟
          </button>
          {l.source !== '真机' && (
            <button onClick={() => l.live()}>返回真机</button>
          )}
        </div>
      )}
      <small>
        {l.recording
          ? '中央静止 1 秒，校准后按动作打标。暂停将结束录制。'
          : '开始录制会重新校准并替换内存样本，请先导出。'}
      </small>
    </section>
  )
}
