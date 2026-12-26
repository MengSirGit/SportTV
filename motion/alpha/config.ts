import type { Hand } from '../../shared/protocol'

/**
 * 规则基线参数。triggerRate 默认 650°/s 及偏航/侧向符号来自 2026-12-21 的 100 次真机挥拍；
 * Alpha 2 筛选与下切时序基于 2026-12-26 的提示录制，仍需独立样本验证。
 */
export type RecognitionSettings = {
  /** 平滑角速度幅值达到此值，开始记录一次挥拍，单位 °/s；默认值由真机主峰分布调参。 */
  triggerRate: number
  /** 某方向累计速度变化达到此值才判「搓」；必须为负的竖直分量，单位 m/s。 */
  chopVerticalDeltaV: number
  /** 一次识别后等待重新武装的时间，单位 ms。 */
  cooldownMs: number
  /** 最低峰值加速度，过低的抖动不应当触发。 */
  minPeakAccel?: number
  /** Alpha 2 的弱动作过滤。个人校准期间关闭。 */
  candidateFilter?: boolean
  powerAnchors?: [number, number, number]
  /** 仅供回放比较旧版力度。 */
  legacyScoring?: boolean
  /**
   * 正反手方向映射：1 为默认握法（右手正手偏航为负），-1 用于手机朝向/握法相反时手动纠正。
   * 只交换正手与反手标签，不改变攻搓判型、力度或触发门限。
   */
  sidePolarity: 1 | -1
}

export const DEFAULT_SETTINGS: RecognitionSettings = {
  triggerRate: 650,
  minPeakAccel: 2,
  candidateFilter: true,
  chopVerticalDeltaV: 0.3,
  cooldownMs: 420,
  sidePolarity: 1,
  powerAnchors: undefined,
}

export type SettingSpec = {
  key: 'triggerRate' | 'chopVerticalDeltaV' | 'cooldownMs'
  label: string
  min: number
  max: number
  step: number
  unit: string
  hint: string
  digits?: number
}

export const SETTING_SPECS: SettingSpec[] = [
  {
    key: 'triggerRate',
    label: '挥拍触发角速度',
    min: 200,
    max: 1200,
    step: 10,
    unit: '°/s',
    hint: '越高越能抑制乱晃，但轻挥更容易漏检。',
  },
  {
    key: 'chopVerticalDeltaV',
    label: '下切速度变化阈值',
    min: 0.1,
    max: 0.8,
    step: 0.05,
    unit: 'm/s',
    digits: 2,
    hint: '挥拍过程中向下累计的速度变化超过它才判搓球。',
  },
  {
    key: 'cooldownMs',
    label: '重复触发冷却',
    min: 250,
    max: 900,
    step: 10,
    unit: 'ms',
    hint: '随挥、回拍不得在此时段内算成第二次击球。',
  },
]

export function validAnchors(a: unknown): a is [number, number, number] {
  return (
    Array.isArray(a) &&
    a.length === 3 &&
    a.every((n) => Number.isFinite(n) && n > 0) &&
    a[0] < a[1] &&
    a[1] < a[2]
  )
}
export function normalizeSettings(input: Partial<RecognitionSettings>): RecognitionSettings {
  const clamp = (n: unknown, fallback: number, lo: number, hi: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback
  return {
    triggerRate: clamp(input.triggerRate, 650, 50, 1200),
    chopVerticalDeltaV: clamp(input.chopVerticalDeltaV, 0.3, 0.02, 2),
    cooldownMs: clamp(input.cooldownMs, 420, 100, 3000),
    minPeakAccel: clamp(input.minPeakAccel, 2, 0, 120),
    candidateFilter: input.candidateFilter !== false,
    legacyScoring: input.legacyScoring === true,
    powerAnchors: validAnchors(input.powerAnchors) ? [...input.powerAnchors] : undefined,
    sidePolarity: input.sidePolarity === -1 ? -1 : 1,
  }
}

export function handLabel(hand: Hand) {
  return hand === 'right' ? '右手' : '左手'
}
