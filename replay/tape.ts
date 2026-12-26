import {
  finite,
  sample,
  time,
  type Hand,
  type Sample,
} from '../shared/protocol'
import { armSliders, sliders, type Settings } from '../motion/settings'
export const marks = [
  '开始右移',
  '开始左移',
  '停住',
  '开始回程',
  '已归位',
] as const
export type Mark = (typeof marks)[number]
export type EventName =
  Mark | 'calibrate' | 'pause' | 'resume' | 'haptic' | 'ready'
export type Entry = { name: EventName; at: number; tMs: number; id?: string }
export type Base = {
  bias: number[]
  q: number[]
  noise: number
  linear: boolean
}
export function tape(
  source: '模拟' | '真机',
  device: string,
  hand: Hand,
  params: Settings,
) {
  return {
    v: 1,
    source,
    device,
    hand,
    params: { ...params },
    baseline: null as Base | null,
    samples: [] as Sample[],
    events: [] as Entry[],
    stats: [] as {
      motion: number
      orientation: number
      rtt: number | null
      fps: number
    }[],
  }
}
export type Tape = ReturnType<typeof tape>
export function mark(
  t: Tape,
  name: EventName,
  tMs = t.samples.at(-1)?.tMs ?? 0,
  id?: string,
) {
  t.events.push({ at: t.samples.length, tMs, name, id })
}
export function decode(raw: string): Tape {
  const t = JSON.parse(raw),
    p = t?.params,
    b = t?.baseline
  if (
    t?.v !== 1 ||
    !['模拟', '真机'].includes(t.source) ||
    !['left', 'right'].includes(t.hand) ||
    typeof t.device !== 'string' ||
    t.device.length > 1024 ||
    !p ||
    !['A', 'B', 'C', 'arm'].includes(p.mode) ||
    (p.mode === 'arm' &&
      Object.entries(armSliders).some(
        ([k, [, lo, hi]]) => !finite(p[k]) || p[k] < lo || p[k] > hi,
      )) ||
    typeof p.assist !== 'boolean' ||
    Object.entries(sliders).some(
      ([k, [, lo, hi]]) => !finite(p[k]) || p[k] < lo || p[k] > hi,
    ) ||
    !(
      b === null ||
      (b &&
        Array.isArray(b.q) &&
        b.q.length === 4 &&
        b.q.every(finite) &&
        Array.isArray(b.bias) &&
        b.bias.length === 3 &&
        b.bias.every(finite) &&
        finite(b.noise) &&
        typeof b.linear === 'boolean')
    ) ||
    !Array.isArray(t.samples) ||
    !t.samples.length ||
    t.samples.length > 200000 ||
    !Array.isArray(t.events) ||
    !Array.isArray(t.stats) ||
    !t.stats.every(
      (s: any) =>
        s &&
        [s.motion, s.orientation, s.fps].every(finite) &&
        (s.rtt === null || finite(s.rtt)),
    ) ||
    !t.events.every(
      (e: Entry, i: number) =>
        e &&
        [...marks, 'calibrate', 'pause', 'resume', 'haptic', 'ready'].includes(
          e.name,
        ) &&
        time(e.tMs) &&
        Number.isInteger(e.at) &&
        e.at >= 0 &&
        e.at <= t.samples.length &&
        (!i || e.at >= t.events[i - 1].at),
    ) ||
    !t.samples.every(
      (s: Sample, i: number) =>
        sample(s) && (!i || s.tMs > t.samples[i - 1].tMs),
    )
  )
    throw Error('录制格式错误')
  return t
}
export class Replay {
  index = 0
  event = 0
  elapsed = 0
  constructor(public data: Tape) {}
  advance(
    ms: number,
    consume: (s: Sample) => void,
    onEvent: (e: Entry) => void = () => {},
  ) {
    const { samples, events } = this.data
    this.elapsed += ms
    while (
      this.index < samples.length &&
      samples[this.index].tMs - samples[0].tMs <= this.elapsed
    ) {
      while (events[this.event]?.at === this.index)
        onEvent(events[this.event++])
      consume(samples[this.index++])
    }
    if (this.index === samples.length)
      while (this.event < events.length) onEvent(events[this.event++])
    return this.index === samples.length
  }
}
