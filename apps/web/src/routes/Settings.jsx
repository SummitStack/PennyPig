import { Link } from 'react-router-dom'
import MainLayout from '../components/Layout/MainLayout'
import StartDateSection from '../components/Settings/StartDateSection'
import SharingSection from '../components/Settings/SharingSection'
import Icon from '../components/ui/Icon'
import { useAuthStore } from '../store/authStore'
import { useTheme } from '../lib/theme'
import { useEffect } from 'react'
import { useTransactionStore } from '../store/transactionStore'
import { getLeafCategories } from '../lib/categories'
import { suggestExperienceCategoryIds } from '../lib/experiences'
import { useStatPrefs } from '../components/Insights/useLifeStats'
import { HouseholdStepper } from '../components/Insights/FoodCostCard'

export default function SettingsPage() {
  const user = useAuthStore((s) => s.user)
  const signOut = useAuthStore((s) => s.signOut)
  const [theme, setTheme] = useTheme()

  return (
    <MainLayout>
      <div className="max-w-3xl space-y-5">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Settings</h1>
        </div>

        <StartDateSection />

        <SettingsSection icon="palette" title="Appearance">
          <div className="inline-flex rounded-xl border border-border-hairline bg-surface-container p-1" role="radiogroup" aria-label="Theme">
            {[
              ['light', 'Light', 'light_mode'],
              ['dark', 'Dark', 'dark_mode'],
            ].map(([value, label, icon]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={theme === value}
                onClick={() => setTheme(value)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-body-sm font-medium transition-colors ${
                  theme === value ? 'bg-surface-base text-on-surface shadow-sm' : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <Icon name={icon} className="text-[18px]" />
                {label}
              </button>
            ))}
          </div>
        </SettingsSection>

        <StatSettings />

        <SettingsSection icon="category" title="Categories">
          <p className="text-body-sm text-on-surface-variant">
            Categories live on the{' '}
            <Link to="/budgets" className="font-semibold text-primary hover:underline">
              Budget
            </Link>{' '}
            page. Tap the pencil next to Category to add, rename, reorder or set an emoji, then Save.
          </p>
        </SettingsSection>

        <SettingsSection icon="rule" title="Rules">
          <p className="text-body-sm text-on-surface-variant">
            Rules file new transactions by payee, mark gig pay, and can hold income for next month.{' '}
            <Link to="/rules" className="font-semibold text-primary hover:underline">
              Manage rules
            </Link>
          </p>
        </SettingsSection>

        <SharingSection />

        <SettingsSection icon="person" title="Account">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-label-md text-on-surface-variant">Signed in as</p>
              <p className="text-body-md font-medium text-on-surface">{user?.email}</p>
            </div>
            <button type="button" onClick={signOut} className="btn btn-secondary">
              <Icon name="logout" className="text-[18px]" />
              Sign out
            </button>
          </div>
        </SettingsSection>
      </div>
    </MainLayout>
  )
}

function SettingsSection({ icon, title, children }) {
  return (
    <section className="card p-5 sm:p-6">
      <div className="mb-3 flex items-center gap-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-container text-on-surface-variant">
          <Icon name={icon} className="text-[18px]" />
        </span>
        <h2 className="font-display text-headline-sm text-on-surface">{title}</h2>
      </div>
      {children}
    </section>
  )
}

/** Pick categories from the budget's spending categories, grouped by their group. */
function CategoryChecklist({ selected, onChange, suggested = [], testid }) {
  const categories = useTransactionStore((s) => s.categories)
  const leaves = getLeafCategories(categories, 'expense').filter((c) => !c.isCcPayment)
  const groups = {}
  for (const c of leaves) {
    const g = categories.find((x) => x.id === c.parentId)?.name || 'Other'
    if (!groups[g]) groups[g] = []
    groups[g].push(c)
  }
  const toggle = (id) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  return (
    <div className="flex flex-col gap-3" data-testid={testid}>
      {Object.entries(groups).map(([g, cats]) => (
        <div key={g}>
          <p className="mb-1.5 text-label-md text-on-surface-variant">{g}</p>
          <div className="flex flex-wrap gap-1.5">
            {cats.map((c) => {
              const on = selected.includes(c.id)
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(c.id)}
                  className={`rounded-full border px-2.5 py-1 text-label-md transition-colors ${
                    on ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border-hairline text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {c.emoji ? `${c.emoji} ` : ''}
                  {c.name}
                  {!on && suggested.includes(c.id) ? ' ·' : ''}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

function StatSettings() {
  const prefs = useStatPrefs()
  const categories = useTransactionStore((s) => s.categories)
  const loadData = useTransactionStore((s) => s.loadData)
  useEffect(() => {
    if (categories.length === 0) loadData()
  }, [categories.length, loadData])
  useEffect(() => {
    if (prefs.loaded && window.location.hash === '#experiences') {
      document.getElementById('experiences')?.scrollIntoView({ block: 'start' })
    }
  }, [prefs.loaded])
  if (!prefs.loaded) return null
  const markedTxns = Object.values(prefs.experienceTxns).filter(Boolean).length
  return (
    <>
      <SettingsSection icon="group" title="Household">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-body-sm text-on-surface-variant">People you buy food for. Food per person on the dashboard divides by this.</p>
          <HouseholdStepper value={prefs.householdSize || 1} onChange={(n) => prefs.save({ householdSize: n })} />
        </div>
      </SettingsSection>

      <SettingsSection icon="restaurant" title="Food categories">
        <p className="mb-3 text-body-sm text-on-surface-variant">
          What counts as food. Categories with “grocer” or “market” in the name count as groceries; the rest as eating out.
          {!prefs.foodPicked ? ' Picked from your category names until you change them.' : ''}
        </p>
        <CategoryChecklist
          selected={prefs.foodCategoryIds}
          onChange={(ids) => prefs.save({ foodCategoryIds: ids })}
          testid="food-categories"
        />
      </SettingsSection>

      <div id="experiences" className="scroll-mt-20">
        <SettingsSection icon="landscape" title="Experiences">
          <p className="mb-3 text-body-sm text-on-surface-variant">
            Spending in these categories counts toward Life well spent. Mark or unmark single transactions with the mountain on the Transactions page
            {markedTxns ? ` (${markedTxns} marked so far)` : ''}. A dot marks a likely fit.
          </p>
          <CategoryChecklist
            selected={prefs.experienceCategoryIds}
            onChange={(ids) => prefs.save({ experienceCategoryIds: ids })}
            suggested={suggestExperienceCategoryIds(categories)}
            testid="experience-categories"
          />
        </SettingsSection>
      </div>

      {prefs.merchantsHidden.length > 0 && (
        <SettingsSection icon="storefront" title="Hidden merchants">
          <p className="mb-2 text-body-sm text-on-surface-variant">Left out of Top merchants.</p>
          <ul>
            {prefs.merchantsHidden.map((k) => (
              <li key={k} className="flex items-center justify-between border-b border-border-hairline py-1.5 text-body-sm last:border-0">
                <span className="capitalize text-on-surface">{k}</span>
                <button
                  type="button"
                  className="text-label-md text-primary"
                  onClick={() => prefs.save({ merchantsHidden: prefs.merchantsHidden.filter((x) => x !== k) })}
                >
                  Show again
                </button>
              </li>
            ))}
          </ul>
        </SettingsSection>
      )}
    </>
  )
}
