// Offline CSV trace for comparing grip recordings in the same arm mode.
// No device identification, pairing tokens or haptic IDs are exported.
import { readFileSync } from 'node:fs'
import { Engine } from '../motion/engine'
import { armDefaults } from '../motion/settings'
import { decode, Replay } from '../replay/tape'

const path = process.argv[2]
if (!path) throw Error('请传入一份 SportTV 录制 JSON 文件路径')
const data = decode(readFileSync(path, 'utf8'))
const create = () => new Engine({ ...armDefaults }, data.hand)
let engine = create()
let paused = false
const lines = [
  'seq,tMs,hand,screenAngle,alpha,beta,gamma,state,yaw,pitch,roll,reach,stroke',
]
new Replay(data).advance(
  Infinity,
  (s) => {
    const accepted = !paused && engine.feed(s)
    const ready = accepted && !!engine.base
    const state = paused
      ? 'pause'
      : !accepted
        ? 'invalid'
        : ready
          ? 'ready'
          : 'calibrating'
    lines.push(
      [
        s.seq,
        s.tMs,
        data.hand,
        s.screenAngle,
        s.orientation?.alpha,
        s.orientation?.beta,
        s.orientation?.gamma,
        state,
        ...(ready
          ? [engine.yaw, engine.pitch, engine.roll, engine.x]
          : [null, null, null, null]),
        ready && engine.swing.hit ? engine.swing.last : '',
      ].join(','),
    )
  },
  (event) => {
    if (event.name === 'pause') paused = true
    if (event.name === 'resume' || event.name === 'calibrate') {
      engine = create()
      paused = false
    }
  },
)
process.stdout.write(lines.join('\n') + '\n')
