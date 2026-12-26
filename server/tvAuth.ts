import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto'

// TV display authorization is deliberately separate from phone pairing codes
// and reconnect keys. A code is short-lived, one-use, attempt-limited and can
// be revoked together with every display key issued through this gate.
export type TvAuthOptions = {
  ttlMs?: number
  maxAttempts?: number
  now?: () => number
  makeCode?: () => string
  makeKey?: () => string
}
export type TvPending = {
  code: string
  expiresAt: number
  remainingMs: number
  attemptsLeft: number
}
export type TvStatus = {
  pending: TvPending | null
  activeDisplays: number
}
export class TvAuth {
  private readonly ttlMs: number
  private readonly maxAttempts: number
  private readonly now: () => number
  private readonly makeCode: () => string
  private readonly makeKey: () => string
  private pending?: { code: string; expiresAt: number; attempts: number }
  private keys = new Set<string>()

  constructor(options: TvAuthOptions = {}) {
    this.ttlMs = options.ttlMs ?? 120000
    this.maxAttempts = options.maxAttempts ?? 5
    this.now = options.now ?? Date.now
    this.makeCode =
      options.makeCode ??
      (() => randomInt(0, 1_000_000).toString().padStart(6, '0'))
    this.makeKey = options.makeKey ?? (() => randomBytes(24).toString('hex'))
  }

  private purge() {
    if (this.pending && this.now() >= this.pending.expiresAt)
      this.pending = undefined
  }

  issue(): TvStatus['pending'] {
    const pending = {
      code: this.makeCode(),
      expiresAt: this.now() + this.ttlMs,
      attempts: 0,
    }
    this.pending = pending
    return this.status().pending
  }

  claim(code: unknown): string | undefined {
    this.purge()
    const pending = this.pending
    if (!pending) return undefined
    const candidate = typeof code === 'string' ? Buffer.from(code) : undefined
    const expected = Buffer.from(pending.code)
    if (
      !candidate ||
      candidate.length !== expected.length ||
      !timingSafeEqual(candidate, expected)
    ) {
      pending.attempts++
      if (pending.attempts >= this.maxAttempts) this.pending = undefined
      return undefined
    }
    this.pending = undefined
    const key = this.makeKey()
    this.keys.add(key)
    return key
  }

  isKey(key: unknown): boolean {
    return typeof key === 'string' && this.keys.has(key)
  }

  revoke(): string[] {
    const keys = [...this.keys]
    this.keys.clear()
    this.pending = undefined
    return keys
  }

  status(): TvStatus {
    this.purge()
    const pending = this.pending
    return {
      pending: pending
        ? {
            code: pending.code,
            expiresAt: pending.expiresAt,
            remainingMs: Math.max(0, pending.expiresAt - this.now()),
            attemptsLeft: Math.max(0, this.maxAttempts - pending.attempts),
          }
        : null,
      activeDisplays: this.keys.size,
    }
  }
}
