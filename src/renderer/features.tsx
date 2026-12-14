import { useEffect, useState } from 'react'
import { FEATURE_NAMES, planHas } from '@shared/licence'
import { MARS_CONTACT_URL } from '@shared/review'

/**
 * What the shop's plan includes. true while it is still being read (the screen is not shown locked for a moment), and for a licence
 * that carries no feature list (older ones and trials: everything is allowed). The app also refuses the calls itself (ipc.ts).
 */
export function useFeature(feature: string): boolean {
  const [features, setFeatures] = useState<string[] | null>(null)
  useEffect(() => {
    const read = () => void window.api.licence.status().then((l) => setFeatures(l.features), () => undefined)
    read()
    window.addEventListener('mars:licence-changed', read)
    return () => window.removeEventListener('mars:licence-changed', read)
  }, [])
  return planHas(features, feature)
}

/** Shown in place of a screen or tab whose feature is not in the shop's plan. */
export function NotInPlan({ feature }: { feature: string }) {
  const name = FEATURE_NAMES[feature] ?? feature
  return (
    <div className="empty" role="status" style={{ display: 'grid', gap: 10, justifyItems: 'center', padding: 32 }}>
      <div style={{ fontSize: 34 }} aria-hidden="true">🔒</div>
      <h2 style={{ margin: 0 }}>{name} is not in your plan</h2>
      <div>Ask MARS to upgrade your plan to use it. Everything else keeps working.</div>
      <a className="btn p" href={MARS_CONTACT_URL} target="_blank" rel="noopener noreferrer">Talk to MARS</a>
    </div>
  )
}
