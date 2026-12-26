import {
  hallImpulse,
  impactSound,
  roomSend,
  voiceRate,
  type Impact,
} from './impactSound'

const masterLevel = 0.86

// The direct sound goes straight to the output. Only the reflections pass
// through the shared convolution kernel, so contact has no reverb latency.
export class CourtMix {
  private output: GainNode
  private hall?: ConvolverNode
  private variation = 0

  constructor(private ctx: BaseAudioContext) {
    this.output = ctx.createGain()
    this.output.gain.value = masterLevel
    this.output.connect(ctx.destination)
    try {
      const hall = ctx.createConvolver()
      const rate = ctx.sampleRate
      const left = hallImpulse(rate, -1)
      const buffer = ctx.createBuffer(2, left.length, rate)
      buffer.getChannelData(0).set(left)
      buffer.getChannelData(1).set(hallImpulse(rate, 1))
      hall.normalize = false
      hall.buffer = buffer
      hall.connect(this.output)
      this.hall = hall
    } catch {
      // Some TV WebViews support basic sound but not stereo convolution.
    }
  }

  mute(value: boolean) {
    this.output.gain.setTargetAtTime(
      value ? 0 : masterLevel,
      this.ctx.currentTime,
      0.004,
    )
  }

  play(kind: Impact, power: number, when = 0) {
    const ctx = this.ctx
    const samples = impactSound(kind, power, this.variation++)
    const buffer = ctx.createBuffer(1, samples.length, voiceRate)
    buffer.getChannelData(0).set(samples)
    const node = ctx.createBufferSource()
    node.buffer = buffer
    node.connect(this.output)
    if (this.hall) {
      const send = ctx.createGain()
      send.gain.value = roomSend(kind, power)
      node.connect(send)
      send.connect(this.hall)
    }
    node.start(when)
  }
}

export class CourtSound {
  private context?: AudioContext
  private mix?: CourtMix
  private silent = false
  get muted() {
    return this.silent
  }
  set muted(value: boolean) {
    this.silent = value
    this.mix?.mute(value)
  }

  // Must be called from a button click to unlock audio in the browser.
  enable() {
    if (this.muted || typeof AudioContext === 'undefined') return
    try {
      this.context ??= new AudioContext({ latencyHint: 'interactive' })
      this.mix ??= new CourtMix(this.context)
      if (this.context.state === 'suspended')
        void this.context.resume().catch(() => {})
    } catch {
      this.muted = true
    }
  }

  play(kind: Impact, power: number) {
    if (this.muted || this.context?.state !== 'running') return
    this.mix?.play(kind, power)
  }

  close() {
    void this.context?.close()
    this.context = undefined
    this.mix = undefined
  }
}
