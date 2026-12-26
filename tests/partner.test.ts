import { readFile } from 'node:fs/promises'
import { test, expect } from 'vitest'
import { Mesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { partnerPose, partnerElbow, partnerRig } from '../game/partner'
import { table } from '../game/court'
import { zones } from '../game/aim'
import { Drill } from '../game/drill'

async function asset(file: string) {
  const bytes = await readFile(
    new URL('../game/assets/' + file + '.glb', import.meta.url),
  )
  return (await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, ''))
    .scene
}

// A single mesh can still contain detached fingers. Walk the actual triangles.
function checkSkin(mesh: Mesh, vertexBudget: number) {
  const geometry = mesh.geometry
  const positions = geometry.getAttribute('position')
  expect(positions.count).toBeLessThanOrEqual(vertexBudget)
  for (const name of ['normal', 'color'])
    expect(geometry.getAttribute(name).count).toBe(positions.count)

  const links = Array.from({ length: positions.count }, (): number[] => [])
  const indices = geometry.index!.array
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2]
    links[a].push(b, c)
    links[b].push(a, c)
    links[c].push(a, b)
  }
  const seen = new Set([0])
  for (const vertex of seen)
    for (const neighbour of links[vertex]) seen.add(neighbour)
  expect(seen.size).toBe(positions.count)
  return positions
}

test('both hands have continuous skin and the five pads meet the correct blade or handle face', async () => {
  const bat = await asset('paddle')
  const skin = checkSkin(bat.getObjectByName('Palm') as Mesh, 8000)
  const fist = (await asset('island-player')).getObjectByName('Fist')!
  checkSkin(fist.getObjectByName('Free_hand') as Mesh, 4000)
  expect(fist.getObjectByName('Free_thumb_nail')).toBeInstanceOf(Mesh)

  // Signed surface offsets in blade space, in metres. Look for the innermost
  // skin within 6 mm of each nail centre on the same side of the racket.
  const pads = [
    ['Index', 0.0069],
    ['Thumb', -0.0069],
    ['Middle', -0.0125],
    ['Ring', -0.0125],
    ['Little', -0.0125],
  ] as const
  let previousY = 0
  for (const [name, surface] of pads) {
    const tip = bat.getObjectByName(name)!
    expect(tip.getObjectByName(name + '_nail')).toBeInstanceOf(Mesh)
    const { x, y, z } = tip.position
    expect(y).toBeLessThan(previousY)
    previousY = y
    expect(Math.sign(z)).toBe(Math.sign(surface))
    let gap = Infinity
    for (let i = 0; i < skin.count; i++) {
      if (skin.getZ(i) * z <= 0) continue
      if (Math.hypot(skin.getX(i) - x, skin.getY(i) - y) > 0.006) continue
      gap = Math.min(gap, Math.abs(skin.getZ(i)) - Math.abs(surface))
    }
    expect(Math.abs(gap), name).toBeLessThan(0.001)
  }
})

test('exported player rig meets both sides of the ball with a connected shakehand grip', async () => {
  const [model, bat] = await Promise.all([
    asset('island-player'),
    asset('paddle'),
  ])
  const animate = partnerRig(model, bat)
  const part = (name: string) => model.getObjectByName(name)!
  expect(part('Head')).toBeDefined()
  expect(part('Eyes').parent).toBe(part('Head'))
  const blade = part('PartnerGrip')
  expect(blade.getObjectByName('Thumb')).toBeDefined()
  expect(blade.getObjectByName('Index')).toBeDefined()
  expect(blade.getObjectByName('Forearm')).toBeUndefined()
  for (const x of [-0.74, 0.74]) {
    const point = new Vector3(x, 1.03, -1.76)
    animate({ point, stroke: 1 }, 0, point)
    model.updateMatrixWorld()
    expect(blade.getWorldPosition(new Vector3()).distanceTo(point)).toBeCloseTo(
      0,
    )
    expect(Math.sign(blade.getWorldDirection(new Vector3()).z)).toBe(
      -Math.sign(x),
    )
    const wrist = blade.localToWorld(new Vector3(-0.047, -0.157, 0))
    const end = part('ForearmR').localToWorld(new Vector3(0, 0.25, 0))
    expect(end.distanceTo(wrist)).toBeCloseTo(0)
    expect(
      part('SleeveR')
        .localToWorld(new Vector3(0, 0.26, 0))
        .distanceTo(part('ForearmR').position),
    ).toBeCloseTo(0)
  }
})

test('the arm reaches the blade and clears the tabletop including short and deep corners', () => {
  let clearance = Infinity,
    longest = 0
  const corners = [-table.width / 2, table.width / 2].flatMap((x) =>
    [0.021, 0.19, table.length / 2].map((depth) => ({ x, depth })),
  )
  for (const zone of [...zones, ...corners])
    for (const peak of [15, 80]) {
      const game = new Drill(0, false, ({ interceptX, shot }) => ({
        canReturn: true,
        moveX: interceptX,
        target: shot % 2 ? 0.8 : -0.8,
        reactionMs: 165,
      }))
      let launch = 1800
      for (let i = 0; i < 3; i++) {
        game.aim.point = zone
        game.swing(launch + 750, peak)
        game.advance(launch + 870, true)
        const next = launch + game.rally!.reply!.end * 1000
        for (let t = launch + 870; t < next + 520; t += 15) {
          game.advance(t, true)
          const p = partnerPose(game.opponent!, t / 1000)
          longest = Math.max(longest, p.wrist.distanceTo(p.shoulder))
          const elbow = partnerElbow(p.shoulder, p.wrist, -1)
          const freeElbow = partnerElbow(p.balance, p.fist, 1)
          for (const joint of [elbow, freeElbow, p.fist, p.wrist]) {
            if (
              joint.z > -table.length / 2 &&
              Math.abs(joint.x) < table.width / 2
            )
              clearance = Math.min(clearance, joint.y - table.height)
          }
        }
        launch = next
      }
    }
  expect(longest).toBeLessThanOrEqual(0.26 + 0.25)
  expect(clearance).toBeGreaterThan(0.035)
  expect(clearance).toBeLessThan(0.3)
})
