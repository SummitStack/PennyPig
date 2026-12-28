import { useEffect, useState } from 'react'
import { isAppStale } from '../../lib/appVersion'
import Icon from './Icon'

const CHECK_EVERY_MS = 15 * 60 * 1000

/**
 * Offers a reload when a newer PennyPig is live than the one this tab
 * loaded. Checks on open, when the tab comes back into view, and every 15
 * minutes. It never reloads by itself, so nothing typed is lost.
 */
export default function UpdateBanner() {
  const [stale, setStale] = useState(false)

  useEffect(() => {
    let alive = true
    const check = async () => {
      if (await isAppStale()) alive && setStale(true)
    }
    check()
    const onVisible = () => document.visibilityState === 'visible' && check()
    document.addEventListener('visibilitychange', onVisible)
    const timer = setInterval(check, CHECK_EVERY_MS)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onVisible)
      clearInterval(timer)
    }
  }, [])

  if (!stale) return null
  return (
    <div
      className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-hairline bg-surface-container px-3.5 py-2.5"
      role="status"
      data-testid="update-banner"
    >
      <p className="flex items-center gap-2 text-body-sm text-on-surface">
        <Icon name="sync" className="text-[18px] text-on-surface-variant" />
        A new version of PennyPig is ready.
      </p>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => window.location.reload()}>
        Reload
      </button>
    </div>
  )
}
