import { Link } from 'react-router-dom'
import Icon from '../ui/Icon'
import { money } from '../../lib/money'
import { useTopMerchants } from './useLifeStats'

/** Where flexible spending went this month, by store. Bills are left out. */
export default function TopMerchantsCard() {
  const r = useTopMerchants({ limit: 5 })
  const days = Math.round((new Date(`${r.to}T12:00:00`) - new Date(`${r.from}T12:00:00`)) / 86400000) + 1
  const bills = r.excluded.filter((e) => e.reason !== 'Hidden by you')
  return (
    <section className="card p-5 sm:p-6" data-testid="top-merchants">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h2 className="flex items-center gap-2 font-display text-headline-sm text-on-surface">
            <Icon name="storefront" className="text-[18px] text-on-surface-variant" />
            Top merchants
          </h2>
          <p className="text-body-sm text-on-surface-variant">This month so far, bills and fixed costs left out</p>
        </div>
        <Link to="/reports?tab=merchants" className="btn btn-ghost btn-sm">
          All
          <Icon name="chevron_right" className="text-[16px]" />
        </Link>
      </div>
      {r.merchants.length === 0 ? (
        <div className="rounded-lg border border-dashed border-outline-variant px-4 py-6 text-center text-body-sm text-on-surface-variant">
          No store spending yet this month.
        </div>
      ) : (
        <ul>
          {r.merchants.map((m) => (
            <li key={m.key} className="flex items-center justify-between gap-3 border-b border-border-hairline py-2 last:border-0" data-testid="merchant-row">
              <div className="min-w-0">
                <p className="truncate text-body-md font-medium text-on-surface">{m.name}</p>
                <p className="truncate text-label-md text-on-surface-variant">
                  {m.count} visit{m.count === 1 ? '' : 's'} · {m.category}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="num text-body-md font-medium text-on-surface">{money(m.total)}</p>
                {m.change != null && Math.abs(m.change) >= 1 && (
                  <p className={`num text-label-md ${m.change > 0 ? 'text-status-warning' : 'text-on-surface-variant'}`}>
                    {m.change > 0 ? '+' : '−'}
                    {money(Math.abs(m.change), { cents: false })} vs the {days} days before
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {bills.length > 0 && (
        <p className="mt-2 text-label-md text-on-surface-variant">
          Left out {bills.length} bill{bills.length === 1 ? '' : 's'} and fixed cost{bills.length === 1 ? '' : 's'} ({money(bills.reduce((s, b) => s + b.total, 0), { cents: false })}).
        </p>
      )}
    </section>
  )
}
