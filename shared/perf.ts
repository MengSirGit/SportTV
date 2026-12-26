// Display-independent performance plumbing. FrameMonitor measures the actual
// requestAnimationFrame cadence of the TV/display page; the connection
// snapshot is published by display/lab.ts once per second so a standalone
// overlay can show it without reaching into the game component.
export const LONG_FRAME_MS = 25

export type FrameSnapshot = {
  fps: number
  longFrames: number
  longFramesRecent: number
  worstFrameMs: number
  lastFrameMs: number
}

export class FrameMonitor {
  fps = 0
  longFrames = 0
  longFramesRecent = 0
  worstFrameMs = 0
  lastFrameMs = 0
  private frames = 0
  private windowStart = -1
  private last = -1

  sample(now: number): FrameSnapshot {
    if (this.windowStart < 0) this.windowStart = now
    if (this.last >= 0) {
      const delta = Math.max(0, now - this.last)
      this.lastFrameMs = delta
      this.frames++
      if (delta > LONG_FRAME_MS) {
        this.longFrames++
        this.longFramesRecent++
      }
      if (delta > this.worstFrameMs) this.worstFrameMs = delta
    }
    this.last = now
    const elapsed = now - this.windowStart
    if (elapsed >= 1000) {
      this.fps = Math.round((this.frames * 1000) / elapsed)
      this.frames = 0
      this.longFramesRecent = 0
      this.windowStart = now
    }
    return this.snapshot()
  }

  snapshot(): FrameSnapshot {
    return {
      fps: this.fps,
      longFrames: this.longFrames,
      longFramesRecent: this.longFramesRecent,
      worstFrameMs: this.worstFrameMs,
      lastFrameMs: this.lastFrameMs,
    }
  }

  reset() {
    this.fps = 0
    this.longFrames = 0
    this.longFramesRecent = 0
    this.worstFrameMs = 0
    this.lastFrameMs = 0
    this.frames = 0
    this.windowStart = -1
    this.last = -1
  }
}

export type ConnectionSnapshot = {
  // Display rAF cadence computed by Lab's own loop; the TV overlay also
  // measures its own independent rAF cadence with FrameMonitor.
  loopFps: number
  motionHz: number
  orientationHz: number
  rttMs: number | null
  stalePoses: number
  disconnects: number
  reconnects: number
  lost: boolean
  paired: boolean
  active: boolean
  source: string
}

let latestConnection: ConnectionSnapshot | null = null
const connectionListeners = new Set<
  (snapshot: ConnectionSnapshot | null) => void
>()

export function reportConnection(snapshot: ConnectionSnapshot | null) {
  latestConnection = snapshot
  for (const listener of connectionListeners) listener(snapshot)
}

export function getConnection(): ConnectionSnapshot | null {
  return latestConnection
}

export function subscribeConnection(
  listener: (snapshot: ConnectionSnapshot | null) => void,
) {
  connectionListeners.add(listener)
  return () => {
    connectionListeners.delete(listener)
  }
}
