export const defaults = {
  mode: 'A' as 'A' | 'B' | 'C' | 'arm',
  gain: 2,
  rotation: 1,
  still: 0.13,
  smooth: 0.24,
  swing: 3.2,
  cooldown: 280,
  assist: false,
}
export type Settings = typeof defaults & { fast?: number }
export const armDefaults = {
  ...defaults,
  mode: 'arm',
  swing: 7.5,
  fast: 26,
  cooldown: 650,
  assist: true,
} satisfies Settings
export const armSliders = {
  rotation: ['展开灵敏度', 0.5, 2, 0.1],
  swing: ['起挥阈值 (m/s²)', 3, 10, 0.5],
  fast: ['快挥阈值 (m/s²)', 12, 50, 1],
} as const
export const sliders = {
  gain: ['移动增益', 0.5, 4, 0.1],
  rotation: ['旋转增益', 0.2, 2, 0.1],
  still: ['静止阈值', 0.02, 0.5, 0.01],
  smooth: ['平滑程度', 0, 0.85, 0.01],
  swing: ['挥拍阈值', 1, 10, 0.1],
  cooldown: ['冷却时间 ms', 150, 900, 10],
} as const
