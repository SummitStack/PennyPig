import { useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../ui/Icon'
import Amount from '../ui/Amount'
import { money } from '../../lib/money'
import { useFoodCost } from './useLifeStats'

export function HouseholdStepper({ value, onChange }) {
  return (
    <div className="inline-flex items-center rounded-lg border border-border-hairline" role="group" aria-label="People in household">
      <button type="button" className="btn btn-ghost btn-sm px-2.5" onClick={() => onChange(Math.max(1, value - 1))} aria-label="One fewer person">
        −
      </button>
      <span className="num w-8 text-center text-body-md font-medium text-on-surface" data-testid="household-size">
        {value}
      </span>
      <button type="button" className="btn btn-ghost btn-sm px-2.5" onClick={() => onChange(Math.min(20, value + 1))} aria-label="One more person">
        +
      </button>
    </div>
  )
}

/** Groceries plus eating out, per person in the household. */
export default function FoodCostCard() {
  const f = useFoodCost()
  const [draft, setDraft] = useState(2)
  const total = f.groceriesPerPerson + f.eatingOutPerPerson
  const groceryPct = total > 0 ? Math.round((f.groceriesPerPerson / total) * 100) : 0

  return (
    <section className="card p-4 sm:p-5" data-testid="food-cost">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-headline-sm text-on-surface">
          <Icon name="restaurant" className="text-[18px] text-on-surface-variant" />
          Food per person
        </h2>
        {f.prefs.householdSize && (
          <Link to="/settings" className="text-label-md text-primary">
            {f.people} {f.people === 1 ? 'person' : 'people'}
          </Link>
        )}
      </div>

      {f.prefs.loaded && !f.prefs.householdSize ? (
        <div className="mt-2" data-testid="household-prompt">
          <p className="text-body-sm text-on-surface-variant">How many people do you buy food for?</p>
          <div className="mt-2 flex items-center gap-2">
            <HouseholdStepper value={draft} onChange={setDraft} />
            <button type="button" className="btn btn-primary btn-sm" onClick={() => f.prefs.save({ householdSize: draft })}>
              Save
            </button>
          </div>
        </div>
      ) : f.prefs.foodCategoryIds.length === 0 ? (
        <p className="mt-2 text-body-sm text-on-surface-variant">
          No food categories found.{' '}
          <Link to="/settings" className="font-semibold text-primary">
            Pick them in Settings
          </Link>
          .
        </p>
      ) : (
        <>
          <Amount
            value={money(f.perPerson, { cents: false })}
            cents={false}
            className="mt-1.5 block text-[28px] font-medium leading-8 tracking-[-0.02em] text-on-surface"
          />
          <p className="mt-0.5 text-body-sm text-on-surface-variant">
            this month{f.projectedPerPerson != null ? `, on pace for ${money(f.projectedPerPerson, { cents: false })}` : ''}
          </p>
          {total > 0 && (
            <div className="mt-3">
              <div className="flex h-1.5 overflow-hidden rounded-full bg-surface-container">
                <div className="bg-primary" style={{ width: `${groceryPct}%` }} />
                <div className="bg-status-warning/70" style={{ width: `${100 - groceryPct}%` }} />
              </div>
              <div className="mt-1.5 flex justify-between text-label-md text-on-surface-variant">
                <span>
                  <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-primary align-middle" />
                  Groceries {money(f.groceriesPerPerson, { cents: false })}
                </span>
                <span>
                  <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-status-warning/70 align-middle" />
                  Eating out {money(f.eatingOutPerPerson, { cents: false })}
                </span>
              </div>
            </div>
          )}
          <p className="mt-2 text-label-md text-on-surface-variant">
            Last month {money(f.lastMonthPerPerson, { cents: false })}
            {f.averagePerPerson != null
              ? ` · ${f.monthsInAverage}-month average ${money(f.averagePerPerson, { cents: false })}`
              : ''}
          </p>
        </>
      )}
    </section>
  )
}
