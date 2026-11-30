'use client'
import { useState } from 'react'
import { PiggyBank, Banknote, CalendarDays, Sparkles, Inbox, Wallet, ShieldCheck, Check, ArrowRight } from 'lucide-react'

/*
 * Draft marketing homepage for signed-out visitors. Plain links only (no
 * router), so it renders the same at /welcome (server) and at / (in the app).
 * Pricing here is placeholder copy: nothing is wired to payments.
 */

const FEATURES = [
  {
    icon: Wallet,
    title: 'A real zero-based budget',
    text: 'Every dollar gets a job. Categories roll over, overspending is easy to cover, and each savings goal shows the month it will be done.',
  },
  {
    icon: Banknote,
    title: 'Payday plan',
    text: 'Save how each paycheck splits once. When pay lands, one tap funds rent, groceries and savings.',
  },
  {
    icon: ShieldCheck,
    title: 'Safe to spend',
    text: 'One number for the rest of the month, after the bills still due. No mental math at the checkout.',
  },
  {
    icon: CalendarDays,
    title: 'Bills calendar and forecast',
    text: 'See every bill and paycheck on a calendar, and what checking will hold each day for the next five weeks.',
  },
  {
    icon: Sparkles,
    title: 'Subscription finder',
    text: 'PennyPig spots the charges that repeat, shows what each costs a year, and adds them to your calendar in a tap.',
  },
  {
    icon: Inbox,
    title: 'Weekly review',
    text: 'Five minutes on Sunday: your week against the last, and every new transaction to confirm or fix.',
  },
]

const STEPS = [
  { n: '1', title: 'Connect your bank', text: 'Read-only access through Plaid. Transactions come in and sort themselves by your rules.' },
  { n: '2', title: 'Plan your paycheck', text: 'Decide once what each paycheck pays for. PennyPig does the assigning every payday.' },
  { n: '3', title: 'Spend with one number', text: 'Check safe to spend before you buy, and do a five-minute review each week.' },
]

const PLANS = [
  {
    name: 'Free',
    monthly: 0,
    yearly: 0,
    blurb: 'The full budget, by hand.',
    items: ['Zero-based budget and goals', 'Manual accounts and CSV import', 'Reports and rules'],
    cta: 'Start free',
  },
  {
    name: 'Plus',
    monthly: 6.99,
    yearly: 59,
    blurb: 'The budget that keeps itself up to date.',
    items: [
      'Everything in Free',
      'Automatic bank sync',
      'Payday plan and safe to spend',
      'Bills calendar and 5-week forecast',
      'Subscription finder and weekly review',
    ],
    cta: 'Start 14-day free trial',
    featured: true,
  },
  {
    name: 'Household',
    monthly: 9.99,
    yearly: 89,
    blurb: 'One budget for two people.',
    items: ['Everything in Plus', 'Invite a partner', 'Shared goals and review'],
    cta: 'Join the waitlist',
    soon: true,
  },
]

const COMPARE = [
  ['Every dollar gets a job (zero-based)', true, false, true],
  ['Bank transactions come in on their own', true, true, false],
  ['Paychecks assigned by your plan', true, false, false],
  ['Safe to spend after bills', true, 'Sometimes', false],
  ['Bills calendar and cash forecast', true, 'Sometimes', false],
  ['Free plan', true, 'Rarely', true],
]

const FAQ = [
  {
    q: 'Is it safe to connect my bank?',
    a: 'PennyPig connects through Plaid with read-only access. We never see your bank password, and PennyPig cannot move money.',
  },
  {
    q: 'What happens when the trial ends?',
    a: 'Pick Plus, or keep using the Free plan with manual accounts. No card is needed to start, and we remind you before the trial ends.',
  },
  {
    q: 'I have budgeted with envelopes before. Will this feel familiar?',
    a: 'Yes. Assign money to categories, cover overspending, roll leftovers forward. PennyPig adds the automation around it.',
  },
  {
    q: 'Can I bring my history from another app?',
    a: 'Import transactions from a CSV export, then connect your bank to keep things current.',
  },
  {
    q: 'Can I cancel anytime?',
    a: 'Yes, in Settings, in two taps. You can export all your data whenever you like.',
  },
]

function price(n) {
  return n === 0 ? '$0' : `$${n % 1 === 0 ? n : n.toFixed(2)}`
}

function Cell({ v }) {
  if (v === true) return <Check className="mx-auto h-4 w-4 text-primary" aria-label="Yes" />
  if (v === false) return <span className="text-on-surface-variant" aria-label="No">–</span>
  return <span className="text-label-md text-on-surface-variant">{v}</span>
}

/** A small, static picture of the app for the hero. */
function HeroMock() {
  return (
    <div className="relative mx-auto w-full max-w-md sm:pb-10" aria-hidden="true">
      <div className="card p-5 shadow-pop">
        <div className="flex items-center gap-2 text-body-sm text-on-surface-variant">
          <span className="h-1.5 w-1.5 rounded-full bg-primary" />
          Safe to spend this month
        </div>
        <p className="mt-1.5 text-[36px] font-medium leading-10 tracking-[-0.03em] text-on-surface">$412.80</p>
        <p className="text-body-sm text-on-surface-variant">About $29.48 a day for the next 14 days.</p>
        <div className="mt-4 rounded-lg bg-primary/10 px-3 py-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-body-sm font-medium text-on-surface">Paycheck · $2,450.00</p>
              <p className="text-label-md text-on-surface-variant">Rent, groceries, vacation, emergency fund</p>
            </div>
            <span className="shrink-0 rounded-md bg-primary px-2.5 py-1 text-label-md font-semibold text-on-primary">Assign</span>
          </div>
        </div>
        <ul className="mt-4 flex flex-col gap-2 text-body-sm">
          {[
            ['Rent', 'Dec 1', '$1,650.00'],
            ['Internet', 'Dec 8', '$70.00'],
            ['Streaming', 'Dec 12', '$15.49'],
          ].map(([n, d, a]) => (
            <li key={n} className="flex items-center justify-between">
              <span className="text-on-surface">
                {n} <span className="text-on-surface-variant">· {d}</span>
              </span>
              <span className="num text-on-surface">{a}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="card absolute -bottom-2 -left-8 hidden w-56 p-3 shadow-pop sm:block">
        <p className="text-label-md text-on-surface-variant">Vacation</p>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-container">
          <div className="h-full w-2/5 rounded-full bg-primary" />
        </div>
        <p className="mt-1 text-label-md text-on-surface">Done Jun 2027 at $250/mo</p>
      </div>
    </div>
  )
}

export default function Landing() {
  const [yearly, setYearly] = useState(true)

  return (
    <div className="min-h-screen bg-surface text-on-surface" data-testid="landing">
      <header className="sticky top-0 z-30 border-b border-border-hairline bg-surface/90 backdrop-blur">
        <nav className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6" aria-label="Main">
          <a href="/welcome" className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-on-primary">
              <PiggyBank size={16} strokeWidth={2} />
            </span>
            <span className="font-display text-[17px] font-semibold tracking-[-0.02em]">PennyPig</span>
          </a>
          <div className="hidden items-center gap-6 text-body-sm text-on-surface-variant md:flex">
            <a href="#features" className="hover:text-on-surface">Features</a>
            <a href="#pricing" className="hover:text-on-surface">Pricing</a>
            <a href="#faq" className="hover:text-on-surface">FAQ</a>
          </div>
          <div className="flex items-center gap-2">
            <a href="/login" className="btn btn-ghost btn-sm">Log in</a>
            <a href="/signup" className="btn btn-primary btn-sm">Start free</a>
          </div>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-16 pt-12 sm:px-6 md:grid-cols-2 md:pt-20">
          <div>
            <p className="eyebrow">Zero-based budgeting, on autopilot</p>
            <h1 className="mt-3 font-display text-[40px] font-semibold leading-[1.05] tracking-[-0.03em] sm:text-[52px]">
              Give every dollar a job. Let PennyPig do the busywork.
            </h1>
            <p className="mt-4 max-w-lg text-body-lg text-on-surface-variant">
              PennyPig syncs your bank, splits each paycheck the way you planned, and tells you what is safe to spend
              today, without the spreadsheet.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <a href="/signup" className="btn btn-primary" data-testid="hero-cta">
                Start your 14-day free trial
                <ArrowRight size={16} />
              </a>
              <a href="#how" className="btn btn-secondary">See how it works</a>
            </div>
            <p className="mt-3 text-label-md text-on-surface-variant">No credit card required. Free plan after the trial.</p>
          </div>
          <HeroMock />
        </section>

        <section className="border-y border-border-hairline bg-surface-container-low">
          <ul className="mx-auto flex max-w-6xl flex-wrap justify-center gap-x-8 gap-y-2 px-4 py-4 text-body-sm text-on-surface-variant sm:px-6">
            {['Read-only bank access', 'We can’t move your money', 'No ads', 'We never sell your data'].map((t) => (
              <li key={t} className="flex items-center gap-2">
                <ShieldCheck size={16} className="text-primary" />
                {t}
              </li>
            ))}
          </ul>
        </section>

        <section id="how" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-16 sm:px-6">
          <p className="eyebrow">How it works</p>
          <h2 className="mt-2 font-display text-[26px] font-semibold leading-[1.2] tracking-[-0.02em] sm:text-[30px]">Three steps, then it mostly runs itself</h2>
          <ol className="mt-8 grid gap-4 md:grid-cols-3">
            {STEPS.map((s) => (
              <li key={s.n} className="card p-5">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 font-display font-semibold text-primary">
                  {s.n}
                </span>
                <h3 className="mt-3 font-display text-headline-sm">{s.title}</h3>
                <p className="mt-1 text-body-sm text-on-surface-variant">{s.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="features" className="mx-auto max-w-6xl scroll-mt-16 px-4 pb-16 sm:px-6">
          <p className="eyebrow">Features</p>
          <h2 className="mt-2 font-display text-[26px] font-semibold leading-[1.2] tracking-[-0.02em] sm:text-[30px]">Everything a budget needs, nothing it doesn’t</h2>
          <p className="mt-2 max-w-2xl text-body-md text-on-surface-variant">
            No investing tips, no credit-score upsells. Just a budget that stays current and tells you what to do next.
          </p>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: I, title, text }) => (
              <li key={title} className="card p-5">
                <I size={20} className="text-primary" />
                <h3 className="mt-3 font-display text-headline-sm">{title}</h3>
                <p className="mt-1 text-body-sm text-on-surface-variant">{text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="mx-auto max-w-4xl px-4 pb-16 sm:px-6">
          <h2 className="font-display text-[26px] font-semibold leading-[1.2] tracking-[-0.02em] sm:text-[30px]">How PennyPig compares</h2>
          <div className="card mt-6 overflow-x-auto">
            <table className="w-full text-body-sm">
              <thead>
                <tr className="border-b border-border-hairline text-label-md text-on-surface-variant">
                  <th className="p-3 text-left font-medium" />
                  <th className="p-3 font-semibold text-primary">PennyPig</th>
                  <th className="p-3 font-medium">Tracking apps</th>
                  <th className="p-3 font-medium">Spreadsheet</th>
                </tr>
              </thead>
              <tbody>
                {COMPARE.map(([label, a, b, c]) => (
                  <tr key={label} className="border-b border-border-hairline last:border-0">
                    <td className="py-3 pl-3 pr-2 text-on-surface sm:p-3">{label}</td>
                    <td className="px-2 py-3 text-center sm:p-3"><Cell v={a} /></td>
                    <td className="px-2 py-3 text-center sm:p-3"><Cell v={b} /></td>
                    <td className="px-2 py-3 text-center sm:p-3"><Cell v={c} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section id="pricing" className="scroll-mt-16 border-t border-border-hairline bg-surface-container-low">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="eyebrow">Pricing</p>
                <h2 className="mt-2 font-display text-[26px] font-semibold leading-[1.2] tracking-[-0.02em] sm:text-[30px]">Start free. Upgrade when it earns it.</h2>
              </div>
              <div className="inline-flex rounded-lg border border-border-hairline bg-surface p-1 text-body-sm" role="group" aria-label="Billing period">
                <button
                  type="button"
                  onClick={() => setYearly(false)}
                  aria-pressed={!yearly}
                  className={`rounded-md px-3 py-1 ${!yearly ? 'bg-surface-container font-medium text-on-surface' : 'text-on-surface-variant'}`}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => setYearly(true)}
                  aria-pressed={yearly}
                  className={`rounded-md px-3 py-1 ${yearly ? 'bg-surface-container font-medium text-on-surface' : 'text-on-surface-variant'}`}
                >
                  Yearly <span className="text-primary">save up to 30%</span>
                </button>
              </div>
            </div>
            <ul className="mt-8 grid gap-4 md:grid-cols-3">
              {PLANS.map((p) => (
                <li
                  key={p.name}
                  className={`card flex flex-col p-6 ${p.featured ? 'border-primary ring-1 ring-primary' : ''}`}
                  data-testid={`plan-${p.name.toLowerCase()}`}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-headline-sm">{p.name}</h3>
                    {p.featured && <span className="chip text-primary">Most popular</span>}
                    {p.soon && <span className="chip">Coming soon</span>}
                  </div>
                  <p className="mt-1 text-body-sm text-on-surface-variant">{p.blurb}</p>
                  <p className="mt-4 flex items-baseline gap-1">
                    <span className="font-display text-[36px] font-semibold tracking-[-0.03em]">
                      {price(yearly ? p.yearly : p.monthly)}
                    </span>
                    <span className="text-body-sm text-on-surface-variant">{p.monthly === 0 ? 'forever' : yearly ? '/year' : '/month'}</span>
                  </p>
                  {yearly && p.yearly > 0 && (
                    <p className="text-label-md text-on-surface-variant">{price(Math.round((p.yearly / 12) * 100) / 100)} a month, billed yearly</p>
                  )}
                  <ul className="mt-4 flex flex-1 flex-col gap-2 text-body-sm">
                    {p.items.map((i) => (
                      <li key={i} className="flex gap-2">
                        <Check size={16} className="mt-0.5 shrink-0 text-primary" />
                        {i}
                      </li>
                    ))}
                  </ul>
                  <a href="/signup" className={`btn mt-6 w-full ${p.featured ? 'btn-primary' : 'btn-secondary'}`}>
                    {p.cta}
                  </a>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-label-md text-on-surface-variant">
              14-day free trial of Plus, no card needed. We email you two days before it ends.
            </p>
          </div>
        </section>

        <section id="faq" className="mx-auto max-w-3xl scroll-mt-16 px-4 py-16 sm:px-6">
          <h2 className="font-display text-[26px] font-semibold leading-[1.2] tracking-[-0.02em] sm:text-[30px]">Questions</h2>
          <div className="mt-6 divide-y divide-border-hairline border-y border-border-hairline">
            {FAQ.map((f) => (
              <details key={f.q} className="group py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-body-md font-medium">
                  {f.q}
                  <span className="text-on-surface-variant transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="mt-2 text-body-sm text-on-surface-variant">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
          <div className="rounded-2xl bg-primary px-6 py-12 text-center text-on-primary sm:px-12">
            <h2 className="font-display text-[26px] font-semibold leading-[1.2] tracking-[-0.02em] sm:text-[30px]">Your next paycheck already has a plan</h2>
            <p className="mx-auto mt-2 max-w-xl text-body-md opacity-90">Set it up in ten minutes. Free for 14 days, no card needed.</p>
            <a href="/signup" className="btn mt-6 bg-surface text-on-surface hover:bg-surface-container">
              Start free
              <ArrowRight size={16} />
            </a>
          </div>
        </section>
      </main>

      <footer className="border-t border-border-hairline">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-label-md text-on-surface-variant sm:px-6">
          <span>© {new Date().getFullYear()} PennyPig</span>
          <div className="flex gap-5">
            <a href="/login" className="hover:text-on-surface">Log in</a>
            <a href="/signup" className="hover:text-on-surface">Sign up</a>
          </div>
        </div>
      </footer>
    </div>
  )
}
