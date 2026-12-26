import { test, expect } from 'vitest'
import {
  FrameMonitor,
  LONG_FRAME_MS,
  getConnection,
  reportConnection,
  subscribeConnection,
  type ConnectionSnapshot,
} from '../shared/perf'
import { Lab } from '../display/lab'
import { simulated } from '../replay/sim'

test('FrameMonitor measures rAF cadence, long frames and worst frame on the TV page', () => {
  const monitor = new FrameMonitor()
  let now = 0
  for (let i = 0; i <= 60; i++) monitor.sample((now = i * (1000 / 60)))
  const normal = monitor.snapshot()
  expect(normal.fps).toBeGreaterThanOrEqual(59)
  expect(normal.fps).toBeLessThanOrEqual(61)
  expect(normal.longFrames).toBe(0)

  // One missed frame interval (40 ms > 25 ms) is visible in the totals and
  // in the recent window; the next full second resets only the recent count.
  monitor.sample((now += 40))
  const slow = monitor.snapshot()
  expect(slow.longFrames).toBe(1)
  expect(slow.longFramesRecent).toBe(1)
  expect(slow.worstFrameMs).toBeCloseTo(40, 6)
  expect(LONG_FRAME_MS).toBe(25)
  for (let i = 0; i < 60; i++) monitor.sample((now += 1000 / 60))
  expect(monitor.snapshot().longFrames).toBe(1)
  expect(monitor.snapshot().longFramesRecent).toBe(0)

  monitor.reset()
  expect(monitor.snapshot()).toMatchObject({
    fps: 0,
    longFrames: 0,
    worstFrameMs: 0,
  })
})

test('connection snapshot store publishes and unsubscribes', () => {
  const seen: (ConnectionSnapshot | null)[] = []
  const unsubscribe = subscribeConnection((snapshot) => seen.push(snapshot))
  const sample: ConnectionSnapshot = {
    loopFps: 58,
    motionHz: 60,
    orientationHz: 60,
    rttMs: 12,
    stalePoses: 0,
    disconnects: 1,
    reconnects: 1,
    lost: false,
    paired: true,
    active: true,
    source: '真机',
  }
  reportConnection(sample)
  expect(getConnection()).toBe(sample)
  expect(seen[seen.length - 1]).toBe(sample)
  reportConnection(null)
  expect(getConnection()).toBeNull()
  const count = seen.length
  unsubscribe()
  reportConnection(sample)
  expect(seen.length).toBe(count)
  reportConnection(null)
})

test('Lab counts stale pose streaks and connection drops/reconnects once per event', () => {
  const lab = new Lab()
  lab.receive({ type: 'invite', code: 'a', networks: [], port: 5443 })
  expect(lab.disconnectCount).toBe(0)
  lab.receive({ type: 'offline' })
  expect(lab.disconnectCount).toBe(1)
  // link's retry loop may notify offline more than once; do not double count.
  lab.receive({ type: 'offline' })
  expect(lab.disconnectCount).toBe(1)
  lab.receive({ type: 'invite', code: 'b', networks: [], port: 5443 })
  expect(lab.reconnectCount).toBe(1)
  expect(lab.disconnectCount).toBe(1)

  lab.receive({ type: 'resume', hand: 'right', device: 'synthetic test' })
  const data = simulated(1).samples
  const stale = (i: number) => ({
    ...data[i],
    orientationTMs: data[i].tMs - 150,
  })
  lab.receive(stale(0))
  lab.receive(stale(1))
  expect(lab.stalePoseCount).toBe(1)
  lab.receive({ ...data[2], orientationTMs: data[2].tMs })
  lab.receive(stale(3))
  expect(lab.stalePoseCount).toBe(2)
  // A fresh Lab starts from zero; counters are per page/session, not global.
  expect(new Lab().stalePoseCount).toBe(0)
})
