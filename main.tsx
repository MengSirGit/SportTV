import { createRoot } from 'react-dom/client'
import { Diagnostics } from './shared/link'
import { Phone } from './controller/Phone'
import { lazy, Suspense } from 'react'
const Desk = lazy(() =>
  import('./display/Desk').then((m) => ({ default: m.Desk })),
)
createRoot(document.getElementById('root')!).render(
  location.pathname === '/diagnostics' ? (
    <Diagnostics />
  ) : location.pathname === '/controller' ? (
    <Phone />
  ) : (
    <Suspense fallback="加载球拍…">
      <Desk />
    </Suspense>
  ),
)
import './style.css'
