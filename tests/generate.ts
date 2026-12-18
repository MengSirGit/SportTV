import { writeFileSync, mkdirSync } from 'node:fs'
import { simulated } from '../replay/sim'
mkdirSync('tests/fixtures', { recursive: true })
writeFileSync('tests/fixtures/simulated.json', JSON.stringify(simulated()))
