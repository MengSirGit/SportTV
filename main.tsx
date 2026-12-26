import { createRoot } from 'react-dom/client'
import { Diagnostics } from './shared/Diagnostics'
import { TvPerf } from './shared/TvPerf'
import { Phone } from './controller/Phone'
import { lazy, Suspense } from 'react'
const Desk = lazy(() =>
  import('./display/Desk').then((m) => ({ default: m.Desk })),
)
const Game = lazy(() => import('./game/Game'))
const lab = location.pathname === '/lab' || location.search === '?lab'
const tvdiag = new URLSearchParams(location.search).has('tvdiag')
createRoot(document.getElementById('root')!).render(
  <>
    {location.pathname === '/diagnostics' ? (
      <Diagnostics />
    ) : location.pathname === '/controller' ? (
      <Phone />
    ) : (
      <Suspense fallback="加载球拍…">{lab ? <Desk /> : <Game />}</Suspense>
    )}
    {tvdiag && <TvPerf />}
  </>,
)
import './style.css'
