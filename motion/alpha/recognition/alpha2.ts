// 右手单设备样本上的候选规则，保留参数开关便于轻挥复测。
export function candidateRejection(accel: number, rollRange: number) {
  if (accel < 20) return 'acceleration'
  if (accel < 45 && rollRange < 60) return 'roll'
  return undefined
}

// 竖向 Δv 的负极值须先于上行极值。时间相对平滑角速度主峰。
export function hasTimedCut(
  min: number,
  minOffsetMs: number,
  maxOffsetMs: number,
  threshold: number,
) {
  return (
    min <= -threshold &&
    minOffsetMs >= -100 &&
    minOffsetMs <= 50 &&
    maxOffsetMs > 0 &&
    maxOffsetMs > minOffsetMs
  )
}
