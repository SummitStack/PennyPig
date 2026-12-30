import { useEffect, useMemo, useRef, useState } from 'react'
import { useTransactionStore } from '../../store/transactionStore'
import { useBudgetStore } from '../../store/budgetStore'
import { getLeafCategories } from '../../lib/categories'
import { leafExpenseOptgroups, resolveToLeafCategoryId } from '../../lib/categorySuggest'
import { absAmount, formatMoney, isInflow, money } from '../../lib/money'
import { normalizePayeeKey } from '../../lib/payee'
import Icon from '../ui/Icon'
import { usePrefsStore } from '../../store/prefsStore'
import { canMarkExperience, isExperience, toggleExperienceMark } from '../../lib/experiences'
import { canBeReimbursable } from '../../lib/reimbursements'
import { isStartingBalance, transferTargets } from '../../lib/txnKinds'
import { ReimburseButton, ReimburseChip, useReimburseDialogs } from './ReimburseControls'

function formatDate(d) {
  const date = d instanceof Date ? d : new Date(`${String(d).slice(0, 10)}T00:00:00`)
  if (Number.isNaN(date.getTime())) return ''
  const sameYear = date.getFullYear() === new Date().getFullYear()
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
}

const SORTABLE_COLUMNS = [
  { key: 'date', label: 'Date', align: 'left', className: 'w-24 px-2 py-2' },
  { key: 'payee', label: 'Payee', align: 'left', className: 'px-2 py-2' },
  { key: 'category', label: 'Category', align: 'left', className: 'w-40 px-2 py-2' },
  { key: 'memo', label: 'Memo', align: 'left', className: 'hidden xl:table-cell w-32 px-2 py-2' },
  {
    key: 'outflow',
    label: 'Outflow',
    align: 'right',
    className: 'w-24 px-2 py-2 text-right',
  },
  {
    key: 'inflow',
    label: 'Inflow',
    align: 'right',
    className: 'w-24 px-2 py-2 text-right',
  },
  {
    key: 'balance',
    label: 'Balance',
    align: 'right',
    className: 'hidden xl:table-cell w-[6.5rem] px-2 py-2 text-right',
    singleAccount: true,
  },
  {
    key: 'cleared',
    label: '',
    align: 'center',
    className: 'w-10 px-1 py-2 text-center',
  },
]

/** Row actions (reimburse, experience, split, delete) sit after the cleared column. */
const ACTIONS_COL_CLASS = 'w-[6.5rem] px-1 py-2'

/**
 * A fixed-size spot for one row icon. Every row gets the same spots whether or
 * not a given action applies to it, so the icons line up from row to row.
 */
function IconSlot({ children, size = 'row' }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ${size === 'card' ? 'h-8 w-8' : 'h-6 w-6'}`}
      data-testid="icon-slot"
    >
      {children}
    </span>
  )
}

/** Clear-and-lock toggle. Uncleared rows show a green C; cleared rows a muted lock. */
function ClearedToggle({ txn, onToggle, size = 'row' }) {
  const card = size === 'card'
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onToggle(txn.id)
      }}
      className={`inline-flex cursor-pointer items-center justify-center rounded ${
        card ? 'h-8 w-8' : 'h-6 w-6'
      } hover:bg-surface-container-high ${
        txn.cleared ? 'text-on-surface-variant/70 hover:text-on-surface' : 'text-status-success'
      }`}
      title={
        txn.cleared
          ? 'Locked & cleared — on budget. Click to unlock (unclear).'
          : 'Uncleared — not on budget yet. Click to clear and lock.'
      }
      aria-label={txn.cleared ? 'Unlock and unclear' : 'Clear and lock'}
      data-testid="cleared-toggle"
    >
      {txn.cleared ? <Icon name="lock" className="text-[16px]" /> : <UnclearedMark />}
    </button>
  )
}

function isDebt(account) {
  return account?.type === 'credit' || account?.type === 'loan'
}

/** Income the user can hold for next month: an inflow filed under income. */
function canHoldForNextMonth(txn) {
  return !txn.transferAccountId && !txn.isSplit && txn.categoryType === 'income' && Number(txn.amount) < 0
}

/**
 * The "C" for an uncleared row. Drawn as an SVG so the letter sits in the exact
 * middle of the ring; a text glyph rides high or low depending on the font.
 */
function UnclearedMark() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" className="block" data-testid="uncleared-mark">
      <circle cx="8" cy="8" r="6.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M10.1 6.1 A2.75 2.75 0 1 0 10.1 9.9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  )
}

function NextMonthToggle({ txn, onToggle }) {
  if (!canHoldForNextMonth(txn)) return null
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onToggle(txn.id, !txn.forNextMonth)
      }}
      className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[11px] font-semibold leading-none transition-colors ${
        txn.forNextMonth
          ? 'border-primary/40 bg-primary/10 text-primary'
          : 'border-border-hairline text-on-surface-variant hover:text-on-surface'
      }`}
      title={txn.forNextMonth ? 'Funds next month’s budget. Click to use it this month.' : 'Use this income next month'}
      aria-pressed={Boolean(txn.forNextMonth)}
    >
      Next mo
    </button>
  )
}

function categorySortLabel(txn) {
  if (txn.transferAccountId) return 'Transfer'
  if (txn.isSplit) {
    return (txn.splits || [])
      .map((s) => s.category || 'Uncategorized')
      .join(', ')
      .toLowerCase()
  }
  return String(txn.category || 'Uncategorized').toLowerCase()
}

function sortValue(txn, key, { getAvailableFor, runningBalances } = {}) {
  switch (key) {
    case 'account':
      return String(txn.account || '').toLowerCase()
    case 'date':
      return new Date(txn.date).getTime() || 0
    case 'payee':
      return String(txn.payee || txn.merchant || '').toLowerCase()
    case 'category':
      return categorySortLabel(txn)
    case 'memo':
      return String(txn.memo || '').toLowerCase()
    case 'outflow':
      return !isInflow(txn.amount) ? absAmount(txn.amount) : null
    case 'inflow':
      return isInflow(txn.amount) ? absAmount(txn.amount) : null
    case 'balance': {
      const bal = runningBalances?.[txn.id]
      return bal == null ? null : Number(bal)
    }
    case 'cleared':
      return txn.cleared === false ? 0 : 1
    default:
      return 0
  }
}

function compareSortValues(a, b, direction) {
  const dir = direction === 'asc' ? 1 : -1
  if (a == null && b == null) return 0
  if (a == null) return 1
  if (b == null) return -1
  if (typeof a === 'string' && typeof b === 'string') {
    return a.localeCompare(b) * dir
  }
  if (a < b) return -1 * dir
  if (a > b) return 1 * dir
  return 0
}

function SortableTh({ column, sortKey, sortDir, onSort }) {
  const active = sortKey === column.key
  const icon = !active ? 'unfold_more' : sortDir === 'asc' ? 'arrow_upward' : 'arrow_downward'
  const justify =
    column.align === 'right'
      ? 'justify-end'
      : column.align === 'center'
        ? 'justify-center'
        : 'justify-start'

  return (
    <th className={`group/th ${column.className}`} aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        onClick={() => onSort(column.key)}
        className={`inline-flex w-full items-center gap-0.5 ${justify} rounded px-0.5 py-0.5 text-label-md font-medium text-on-surface-variant hover:bg-surface-container hover:text-on-surface`}
        title={`Sort by ${column.label}`}
      >
        <span>{column.label}</span>
        <Icon
          name={icon}
          className={`text-[14px] ${active ? 'text-on-surface' : 'opacity-0 group-hover/th:opacity-50'}`}
        />
      </button>
    </th>
  )
}

export function CategorySelect({
  value,
  categories,
  onChange,
  disabled = false,
  className = 'select-quiet w-full max-w-[11rem] cursor-pointer truncate rounded-md border border-transparent bg-transparent px-1 py-0.5 text-body-sm text-on-surface hover:border-border-hairline focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-60',
  emptyLabel = 'Uncategorized',
  ariaLabel = 'Category',
  transferAccounts = [],
}) {
  const expenseGroups = leafExpenseOptgroups(categories)
  const incomeLeaves = getLeafCategories(categories, 'income')
  const isTransferValue = typeof value === 'string' && value.startsWith(TRANSFER_PREFIX)
  const resolvedValue = isTransferValue ? value : resolveToLeafCategoryId(categories, value) || value || ''

  return (
    <select
      className={className}
      value={resolvedValue}
      onChange={(e) => onChange(e.target.value || null)}
      onClick={(e) => e.stopPropagation()}
      disabled={disabled}
      aria-label={ariaLabel}
      title="Pick a subcategory (final budget category)"
    >
      <option value="">{emptyLabel}</option>
      {expenseGroups.map((group) => (
        <optgroup key={group.label} label={group.label}>
          {group.items.map((leaf) => (
            <option key={leaf.id} value={leaf.id}>
              {leaf.emoji ? `${leaf.emoji} ` : ''}
              {leaf.name}
            </option>
          ))}
        </optgroup>
      ))}
      {incomeLeaves.length > 0 && (
        <optgroup label="Income">
          {incomeLeaves.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.emoji ? `${cat.emoji} ` : ''}
              {cat.name}
            </option>
          ))}
        </optgroup>
      )}
      {transferAccounts.length > 0 && (
        <optgroup label="Transfer with another account">
          {transferAccounts.map((a) => (
            <option key={a.id} value={`${TRANSFER_PREFIX}${a.id}`}>
              Transfer: {a.name}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  )
}

const TRANSFER_PREFIX = 'transfer:'

/**
 * What goes in a row's category spot. Transfers and reimbursable spending
 * keep a picker, so a transfer can become a category again and a job or
 * kids expense can sit in Work Expenses or Kids while it waits to be paid back.
 */
function CategoryCellBody({ txn, categories, transferAccounts, selectClassName, onPick, onSetForNextMonth, onReimburse, card = false }) {
  const isTransfer = Boolean(txn.transferAccountId)
  const muted = card ? 'flex-1 text-body-sm text-on-surface-variant' : 'px-1 text-body-sm text-on-surface-variant'
  if (isStartingBalance(txn)) {
    return (
      <span className={muted} title="What this account held when PennyPig started tracking it. It's money to assign, not income." data-testid="starting-balance-label">
        Starting balance
      </span>
    )
  }
  if (isTransfer) {
    return (
      <div className={`flex min-w-0 items-center gap-1 ${card ? 'flex-1' : ''}`}>
        <CategorySelect
          value={`${TRANSFER_PREFIX}${txn.transferAccountId}`}
          categories={categories}
          transferAccounts={transferAccounts}
          onChange={(v) => onPick(txn, v)}
          className={selectClassName}
          ariaLabel="Transfer or category"
        />
        {!txn.transferTransactionId && (
          <span className="shrink-0 text-label-sm text-on-surface-variant" title="The matching row in the other account hasn't shown up yet. Mark it as a transfer too when it does.">
            one side
          </span>
        )}
      </div>
    )
  }
  if (txn.excludeFromBudget && txn.reimbursementOf?.length) {
    return (
      <div className={card ? 'min-w-0 flex-1' : 'px-1'}>
        <ReimburseChip txn={txn} onOpen={onReimburse} />
      </div>
    )
  }
  if (txn.excludeFromBudget && !txn.reimbursable) {
    return (
      <span
        className={muted}
        title={txn.inTrackingAccount ? 'This account is tracked for net worth only' : 'Recorded before you started budgeting'}
      >
        Not in budget
      </span>
    )
  }
  if (txn.isSplit) {
    return card ? (
      <span className="truncate text-body-sm text-on-surface-variant">
        Split: {(txn.splits || []).map((sp) => sp.category || 'Uncategorized').join(', ')}
      </span>
    ) : (
      <div className="flex min-w-0 items-center gap-1 px-1">
        <span className="shrink-0 rounded bg-surface-container-high px-1.5 py-0.5 text-label-sm font-medium text-on-surface-variant">
          Split
        </span>
        <span className="truncate text-body-sm text-on-surface-variant">
          {(txn.splits || []).map((sp) => sp.category || 'Uncategorized').join(', ')}
        </span>
      </div>
    )
  }
  return (
    <div className={`flex min-w-0 items-center gap-1 ${card ? 'flex-1' : ''}`}>
      <CategorySelect
        value={txn.categoryId}
        categories={categories}
        transferAccounts={txn.reimbursable ? [] : transferAccounts}
        onChange={(v) => onPick(txn, v)}
        className={selectClassName}
        emptyLabel={txn.reimbursable ? 'No category' : 'Uncategorized'}
      />
      <NextMonthToggle txn={txn} onToggle={onSetForNextMonth} />
      <ReimburseChip txn={txn} onOpen={onReimburse} compact={Boolean(txn.reimbursable)} />
    </div>
  )
}

function EditablePayee({ txn, displayPayee, onSave, readOnly = false }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(txn.payee)
  const inputRef = useRef(null)

  useEffect(() => {
    setValue(txn.payee)
  }, [txn.payee])

  useEffect(() => {
    if (editing) inputRef.current?.focus()
  }, [editing])

  const commit = async () => {
    setEditing(false)
    if (value.trim() && value.trim() !== txn.payee) {
      await onSave(txn.id, value.trim())
    } else {
      setValue(txn.payee)
    }
  }

  if (readOnly) {
    return (
      <span
        className="block w-full truncate px-1 py-0.5 text-body-sm font-medium text-on-surface"
        title={displayPayee}
      >
        {displayPayee}
      </span>
    )
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape') {
            setValue(txn.payee)
            setEditing(false)
          }
        }}
        onClick={(e) => e.stopPropagation()}
        className="w-full rounded border border-primary bg-surface px-1 py-0.5 text-body-sm text-on-surface outline-none"
        title={txn.merchant !== txn.payee ? `Bank: ${txn.merchant}` : undefined}
      />
    )
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        setEditing(true)
      }}
      className="w-full truncate rounded px-1 py-0.5 text-left text-body-sm font-medium text-on-surface hover:bg-surface-container"
      title={
        txn.merchant !== txn.payee
          ? `Bank name: ${txn.merchant} (click to rename)`
          : 'Click to rename payee'
      }
    >
      {displayPayee}
    </button>
  )
}

function EditableMemo({ txn, onSave }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(txn.memo || '')
  const inputRef = useRef(null)

  useEffect(() => {
    setValue(txn.memo || '')
  }, [txn.memo])

  useEffect(() => {
    if (editing) inputRef.current?.focus()
  }, [editing])

  const commit = async () => {
    setEditing(false)
    if ((value || '') !== (txn.memo || '')) {
      await onSave(txn.id, value)
    }
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape') {
            setValue(txn.memo || '')
            setEditing(false)
          }
        }}
        onClick={(e) => e.stopPropagation()}
        className="w-full rounded border border-primary bg-surface px-1 py-0.5 text-body-sm text-on-surface outline-none"
      />
    )
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        setEditing(true)
      }}
      className="w-full truncate rounded px-1 py-0.5 text-left text-body-sm text-on-surface-variant hover:bg-surface-container"
    >
      {txn.memo || <span className="text-on-surface-variant/0 group-hover/row:text-on-surface-variant/50">Add memo</span>}
    </button>
  )
}

function SplitEditor({ txn, categories, onSave, onClear, onClose }) {
  const targetTotal = absAmount(txn.amount)
  const [lines, setLines] = useState(() =>
    (txn.splits?.length ? txn.splits : [{ categoryId: '', amount: targetTotal, memo: '' }]).map(
      (s) => ({
        categoryId: s.categoryId || '',
        amount: String(s.amount ?? ''),
        memo: s.memo || '',
      })
    )
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const lineTotal = lines.reduce((sum, line) => sum + Math.abs(Number(line.amount) || 0), 0)
  const balanced = Math.abs(lineTotal - targetTotal) < 0.01

  const field =
    'rounded border border-border-hairline bg-surface px-1.5 py-0.5 text-body-sm text-on-surface outline-none focus:border-primary'

  const addLine = () => {
    const remaining = Math.max(0, targetTotal - lineTotal)
    setLines((prev) => [
      ...prev,
      { categoryId: '', amount: remaining > 0 ? String(remaining) : '', memo: '' },
    ])
  }

  const updateLine = (index, patch) => {
    setLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line)))
  }

  const removeLine = (index) => {
    setLines((prev) => prev.filter((_, i) => i !== index))
  }

  const handleSave = async (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (!balanced) {
      setError(`Splits must total ${formatMoney(targetTotal)}`)
      return
    }
    setSaving(true)
    setError(null)
    const result = await onSave(
      txn.id,
      lines.map((line) => ({
        categoryId: line.categoryId || null,
        amount: Math.abs(Number(line.amount) || 0),
        memo: line.memo || '',
      }))
    )
    setSaving(false)
    if (!result?.success) {
      setError(result?.error || 'Could not save splits')
      return
    }
    onClose()
  }

  const handleClear = async (e) => {
    e.preventDefault()
    e.stopPropagation()
    setSaving(true)
    setError(null)
    const result = await onClear(txn.id)
    setSaving(false)
    if (!result?.success) {
      setError(result?.error || 'Could not clear splits')
      return
    }
    onClose()
  }

  return (
    <form
      onSubmit={handleSave}
      onClick={(e) => e.stopPropagation()}
      className="space-y-2 rounded-lg border border-border-hairline bg-surface-container p-2"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-label-sm font-semibold text-on-surface">Split transaction</span>
        <span className="text-label-sm tabular-nums text-on-surface-variant">
          {formatMoney(lineTotal)} / {formatMoney(targetTotal)}
        </span>
      </div>
      <div className="space-y-1">
        {lines.map((line, index) => (
          <div key={index} className="flex flex-wrap items-center gap-1">
            <CategorySelect
              value={line.categoryId}
              categories={categories}
              onChange={(id) => updateLine(index, { categoryId: id || '' })}
            />
            <input
              type="number"
              step="0.01"
              min="0"
              value={line.amount}
              onChange={(e) => updateLine(index, { amount: e.target.value })}
              className={`${field} w-20 tabular-nums`}
              placeholder="0.00"
            />
            <input
              value={line.memo}
              onChange={(e) => updateLine(index, { memo: e.target.value })}
              placeholder="Memo"
              className={`${field} min-w-[6rem] flex-1`}
            />
            {lines.length > 1 && (
              <button
                type="button"
                onClick={() => removeLine(index)}
                className="rounded p-0.5 text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                aria-label="Remove split line"
              >
                <Icon name="close" className="text-[14px]" />
              </button>
            )}
          </div>
        ))}
      </div>
      {error && <p className="text-label-sm text-status-error">{error}</p>}
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={addLine}
          className="rounded px-2 py-0.5 text-label-sm text-primary hover:bg-surface-container-high"
        >
          + Add line
        </button>
        <button
          type="submit"
          disabled={saving || !balanced}
          className="rounded bg-primary px-2 py-0.5 text-label-sm font-semibold text-on-primary disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
        {txn.isSplit && (
          <button
            type="button"
            onClick={handleClear}
            disabled={saving}
            className="rounded border border-border-hairline px-2 py-0.5 text-label-sm text-on-surface-variant"
          >
            Clear
          </button>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onClose()
          }}
          className="rounded px-2 py-0.5 text-label-sm text-on-surface-variant hover:bg-surface-container-high"
        >
          Cancel
        </button>
      </div>
    </form>
  )
}

/** Experience marks from saved preferences: categories that count, plus per-transaction overrides. */
function useExperienceMarks() {
  const prefs = usePrefsStore((s) => s.prefs)
  const loaded = usePrefsStore((s) => s.loaded)
  const load = usePrefsStore((s) => s.load)
  const save = usePrefsStore((s) => s.save)
  useEffect(() => {
    if (!loaded) load()
  }, [loaded, load])
  return useMemo(
    () => ({
      categoryIds: Array.isArray(prefs.experienceCategoryIds) ? prefs.experienceCategoryIds : [],
      txnMarks: prefs.experienceTxns && typeof prefs.experienceTxns === 'object' ? prefs.experienceTxns : {},
      save,
    }),
    [prefs.experienceCategoryIds, prefs.experienceTxns, save]
  )
}

/** Mountain button: counts this transaction toward Life well spent, or stops counting it. */
function ExperienceToggle({ txn, compact = false }) {
  const marks = useExperienceMarks()
  if (!canMarkExperience(txn)) return null
  const on = isExperience(txn, marks)
  const toggle = (e) => {
    e.stopPropagation()
    marks.save({ experienceTxns: toggleExperienceMark(txn, marks) })
  }
  const label = on ? 'Stop counting as an experience' : 'Count as an experience'
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      aria-label={label}
      title={label}
      data-testid="experience-toggle"
      className={
        compact
          ? `btn btn-ghost h-8 w-8 shrink-0 p-0 ${on ? 'text-primary' : 'text-on-surface-variant'}`
          : `rounded p-1 transition-opacity hover:bg-surface-container-high ${
              on
                ? 'text-primary'
                : 'text-on-surface-variant opacity-0 hover:text-on-surface focus-visible:opacity-100 group-hover/row:opacity-100'
            }`
      }
    >
      <Icon name="landscape" className={compact ? 'text-[16px]' : 'text-[16px]'} />
    </button>
  )
}

function TransactionRow({
  txn,
  accountsById,
  categories,
  selected,
  splitOpen,
  accountBalance,
  showAccount = true,
  showBalance = false,
  onSetForNextMonth,
  onToggleSelected,
  onToggleSplit,
  onCategorize,
  onPick,
  transferAccounts = [],
  onRenamePayee,
  onUpdateMemo,
  onToggleCleared,
  onSetSplits,
  onClearSplits,
  onDelete,
  onReimburse,
}) {
  const isTransfer = Boolean(txn.transferAccountId)
  const otherAccountName = isTransfer
    ? accountsById[txn.transferAccountId]?.name || 'Account'
    : null
  const displayPayee = isTransfer ? `Transfer: ${otherAccountName}` : txn.payee
  const columnCount = showBalance ? 10 : 9

  const outflow = !isInflow(txn.amount) ? absAmount(txn.amount) : null
  const inflowAmt = isInflow(txn.amount) ? absAmount(txn.amount) : null

  return (
    <>
      <tr
        className={`group/row border-b border-border-hairline last:border-0 transition-colors hover:bg-surface-container-low ${
          selected ? 'bg-primary/[0.06]' : ''
        }`}
        onClick={() => onToggleSelected(txn.id)}
      >
        <td className="px-2 py-1">
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelected(txn.id)}
            onClick={(e) => e.stopPropagation()}
            aria-label={`Select ${displayPayee}`}
            className="accent-primary"
          />
        </td>
        <td className="whitespace-nowrap px-2 py-1 text-on-surface-variant">
          {formatDate(txn.date)}
        </td>
        <td className="min-w-0 px-1 py-1">
          {/* Account sits beside the payee, not under it, so each row is one line tall. */}
          <div className="flex min-w-0 items-baseline gap-1.5">
            <div className="min-w-[4rem] flex-1">
              <EditablePayee
                txn={txn}
                displayPayee={displayPayee}
                onSave={onRenamePayee}
                readOnly={isTransfer}
              />
            </div>
            {showAccount && (
              <span
                className="min-w-0 max-w-[7rem] truncate text-label-sm text-on-surface-variant"
                title={txn.account || ''}
                data-testid="txn-account"
              >
                {txn.account || '…'}
              </span>
            )}
          </div>
        </td>
        <td className="overflow-hidden px-1 py-1">
          <CategoryCellBody
            txn={txn}
            categories={categories}
            transferAccounts={transferAccounts}
            onPick={onPick}
            onSetForNextMonth={onSetForNextMonth}
            onReimburse={onReimburse}
          />
        </td>
        <td className="hidden px-1 py-1 xl:table-cell">
          <EditableMemo txn={txn} onSave={onUpdateMemo} />
        </td>
        <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums text-on-surface">
          {outflow != null ? `\u2212${formatMoney(outflow)}` : ''}
        </td>
        <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums text-primary">
          {inflowAmt != null ? `+${formatMoney(inflowAmt)}` : ''}
        </td>
        {showBalance && (
          <td
            className={`hidden whitespace-nowrap px-2 py-1 text-right tabular-nums xl:table-cell ${
              'text-on-surface-variant'
            }`}
            title="Account balance after this transaction"
          >
            {accountBalance == null ? '' : money(accountBalance)}
          </td>
        )}
        <td className="px-1 py-0.5 text-center">
          <div className="flex items-center justify-center">
            <IconSlot>
              <ClearedToggle txn={txn} onToggle={onToggleCleared} />
            </IconSlot>
          </div>
        </td>
        <td className="px-1 py-0.5">
          <div className="flex items-center justify-end">
            <IconSlot>
              <ReimburseButton txn={txn} onOpen={onReimburse} />
            </IconSlot>
            <IconSlot>
              <ExperienceToggle txn={txn} />
            </IconSlot>
            <IconSlot>
              {!isTransfer && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onToggleSplit(txn.id)
                  }}
                  className="rounded p-1 text-on-surface-variant opacity-0 transition-opacity hover:bg-surface-container-high hover:text-on-surface focus-visible:opacity-100 group-hover/row:opacity-100"
                  title={splitOpen ? 'Close split editor' : 'Split transaction'}
                  aria-label="Split transaction"
                >
                  <Icon name="call_split" className="text-[16px]" />
                </button>
              )}
            </IconSlot>
            <IconSlot>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onDelete(txn)
                }}
                className="rounded p-1 text-on-surface-variant opacity-0 transition-opacity hover:bg-status-error/10 hover:text-status-error focus-visible:opacity-100 group-hover/row:opacity-100"
                title="Delete transaction"
                aria-label="Delete transaction"
              >
                <Icon name="delete" className="text-[16px]" />
              </button>
            </IconSlot>
          </div>
        </td>
      </tr>
      {splitOpen && !isTransfer && (
        <tr className="border-b border-border-hairline/70 bg-surface-container/40">
          <td colSpan={columnCount} className="px-3 py-1.5">
            <SplitEditor
              txn={txn}
              categories={categories}
              onSave={onSetSplits}
              onClear={onClearSplits}
              onClose={() => onToggleSplit(txn.id)}
            />
          </td>
        </tr>
      )}
    </>
  )
}

/** Phone layout: one card per transaction instead of a sideways-scrolling table. */
function TransactionCard({
  onSetForNextMonth,
  txn,
  accountsById,
  categories,
  selected,
  onToggleSelected,
  onCategorize,
  onPick,
  transferAccounts = [],
  onToggleCleared,
  onDelete,
  onReimburse,
}) {
  const isTransfer = Boolean(txn.transferAccountId)
  const displayPayee = isTransfer
    ? `Transfer: ${accountsById[txn.transferAccountId]?.name || 'Account'}`
    : txn.payee
  const inflow = isInflow(txn.amount)
  const amt = absAmount(txn.amount)

  return (
    <li
      className={`flex items-start gap-3 px-3 py-2 ${selected ? 'bg-primary/10' : ''}`}
      data-testid="txn-card"
    >
      <input
        type="checkbox"
        checked={selected}
        onChange={() => onToggleSelected(txn.id)}
        aria-label={`Select ${displayPayee}`}
        className="mt-1 accent-primary"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <p className="truncate text-body-md font-medium text-on-surface">{displayPayee}</p>
          <p
            className={`num shrink-0 text-body-md font-medium ${
              inflow ? 'text-primary' : 'text-on-surface'
            }`}
          >
            {inflow ? '+' : '\u2212'}
            {money(amt)}
          </p>
        </div>
        <p className="mt-0.5 truncate text-label-md text-on-surface-variant">
          {formatDate(txn.date)} · {txn.account || '…'}
          {!txn.cleared && !isTransfer ? ' · Uncleared' : ''}
        </p>
        <div className="mt-1.5 flex items-center gap-1">
          <CategoryCellBody
            card
            txn={txn}
            categories={categories}
            transferAccounts={transferAccounts}
            onPick={onPick}
            onSetForNextMonth={onSetForNextMonth}
            onReimburse={onReimburse}
            selectClassName={`select-quiet min-w-0 flex-1 rounded-lg border px-2 py-1.5 pr-6 text-body-sm ${
              txn.categoryId || txn.transferAccountId || txn.reimbursable
                ? 'border-border-hairline bg-surface-base text-on-surface'
                : 'border-status-warning/40 bg-status-warning/10 text-on-surface'
            }`}
          />
          <IconSlot size="card">
            {!isTransfer && <ClearedToggle txn={txn} onToggle={onToggleCleared} size="card" />}
          </IconSlot>
          <IconSlot size="card">
            <ReimburseButton txn={txn} compact onOpen={onReimburse} />
          </IconSlot>
          <IconSlot size="card">
            <ExperienceToggle txn={txn} compact />
          </IconSlot>
          <IconSlot size="card">
            <button
              type="button"
              onClick={() => onDelete(txn)}
              className="btn btn-ghost h-8 w-8 shrink-0 p-0 text-on-surface-variant"
              aria-label="Delete transaction"
            >
              <Icon name="delete" className="text-[16px]" />
            </button>
          </IconSlot>
        </div>
      </div>
    </li>
  )
}

/** Shown when transactions are selected: categorize or clear them all at once. */
function BulkBar({ count, categories, onCategorize, onClear, onExperience, onReimbursable, onDone, busy }) {
  return (
    <div
      className="sticky top-14 z-20 flex flex-wrap items-center gap-2 border-b border-border-hairline bg-surface-container px-3 py-2 lg:top-0"
      data-testid="bulk-bar"
    >
      <span className="text-body-sm font-semibold text-on-surface">{count} selected</span>
      <CategorySelect
        value=""
        categories={categories}
        onChange={(id) => id && onCategorize(id)}
        disabled={busy}
        emptyLabel="Categorize as…"
        ariaLabel="Categorize selected as"
        className="field w-auto min-w-[10rem] flex-1 py-1.5 sm:flex-none"
      />
      <button type="button" className="btn btn-secondary btn-sm" onClick={onClear} disabled={busy}>
        <Icon name="lock" className="text-[16px]" />
        Clear
      </button>
      <button type="button" className="btn btn-secondary btn-sm" onClick={onExperience} disabled={busy} data-testid="bulk-experience">
        <Icon name="landscape" className="text-[16px]" />
        Experience
      </button>
      {onReimbursable && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={onReimbursable} disabled={busy} data-testid="bulk-reimbursable">
          <Icon name="work" className="text-[16px]" />
          Reimbursable
        </button>
      )}
      <button type="button" className="btn btn-ghost btn-sm ml-auto" onClick={onDone} disabled={busy}>
        Deselect
      </button>
    </div>
  )
}

export default function TransactionList() {
  const transactions = useTransactionStore((state) => state.transactions)
  const filter = useTransactionStore((state) => state.filter)
  const categories = useTransactionStore((state) => state.categories)
  const accounts = useTransactionStore((state) => state.accounts)
  const selectedIds = useTransactionStore((state) => state.selectedIds)
  const toggleSelected = useTransactionStore((state) => state.toggleSelected)
  const setSelectedIds = useTransactionStore((state) => state.setSelectedIds)
  const categorizeTransaction = useTransactionStore(
    (state) => state.categorizeTransaction
  )
  const renamePayee = useTransactionStore((state) => state.renamePayee)
  const updateMemo = useTransactionStore((state) => state.updateMemo)
  const toggleCleared = useTransactionStore((state) => state.toggleCleared)
  const setSplits = useTransactionStore((state) => state.setSplits)
  const clearSplits = useTransactionStore((state) => state.clearSplits)
  const deleteTransaction = useTransactionStore((state) => state.deleteTransaction)
  const setForNextMonth = useTransactionStore((state) => state.setForNextMonth)
  // The running balance only makes sense inside one account.
  const singleAccount = Boolean(filter.accountId)
  const getAvailableFor = useBudgetStore((state) => state.getAvailableFor)
  const budgets = useBudgetStore((state) => state.budgets)
  const currentMonth = useBudgetStore((state) => state.currentMonth)

  const experienceMarks = useExperienceMarks()
  const reimbursementsReady = useTransactionStore((state) => state.reimbursementsReady)
  const setReimbursable = useTransactionStore((state) => state.setReimbursable)
  const { openFor: openReimburse, dialogs: reimburseDialogs } = useReimburseDialogs()
  const [splitOpenId, setSplitOpenId] = useState(null)
  const [sortKey, setSortKey] = useState(null)
  const [sortDir, setSortDir] = useState('desc')

  const accountsById = useMemo(
    () => Object.fromEntries(accounts.map((a) => [a.id, a])),
    [accounts]
  )

  // Balance after each transaction, walking back from the account's current
  // balance. Before, every row repeated the current balance.
  const runningBalances = useMemo(() => {
    const byAccount = {}
    for (const t of transactions) {
      if (!t.accountId) continue
      ;(byAccount[t.accountId] ||= []).push(t)
    }
    const out = {}
    for (const [accountId, rows] of Object.entries(byAccount)) {
      const acct = accountsById[accountId]
      if (!acct) continue
      rows.sort(
        (a, b) => new Date(b.date) - new Date(a.date) || String(b.id).localeCompare(String(a.id))
      )
      // Cards and loans count as money owed, as on the Accounts page.
      const raw = Number(acct.balance) || 0
      let bal = isDebt(acct) ? -Math.abs(raw) : raw
      for (const t of rows) {
        out[t.id] = bal
        bal += Number(t.amount) || 0
      }
    }
    return out
  }, [transactions, accountsById])

  const filtered = useMemo(() => {
    const rows = useTransactionStore.getState().getFilteredTransactions()
    if (!sortKey) return rows
    const ctx = { getAvailableFor, runningBalances }
    return [...rows].sort((a, b) => {
      const primary = compareSortValues(
        sortValue(a, sortKey, ctx),
        sortValue(b, sortKey, ctx),
        sortDir
      )
      if (primary !== 0) return primary
      const byDate = new Date(b.date) - new Date(a.date)
      if (byDate !== 0) return byDate
      return String(a.id).localeCompare(String(b.id))
    })
  }, [
    transactions,
    filter,
    sortKey,
    sortDir,
    getAvailableFor,
    runningBalances,
    budgets,
    currentMonth,
  ])

  const handleSort = (key) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
      return
    }
    setSortKey(key)
    setSortDir(
      key === 'date' ||
        key === 'outflow' ||
        key === 'inflow' ||
        key === 'available' ||
        key === 'balance'
        ? 'desc'
        : 'asc'
    )
  }

  const allSelected =
    filtered.length > 0 && filtered.every((t) => selectedIds.includes(t.id))

  const toggleAll = () => {
    if (allSelected) setSelectedIds([])
    else setSelectedIds(filtered.map((t) => t.id))
  }

  const toggleSplit = (id) => {
    setSplitOpenId((current) => (current === id ? null : id))
  }

  const handleDelete = async (txn) => {
    const label = txn.transferTransactionId
      ? 'Delete this transfer (both sides)?'
      : `Delete "${txn.payee}"?`
    if (!window.confirm(label)) return
    await deleteTransaction(txn.id)
  }

  // After categorizing one transaction, offer to give the same category to the
  // payee's other uncategorized transactions. Before, the rule only applied to
  // future imports and older ones had to be done one by one.
  const [payeePrompt, setPayeePrompt] = useState(null) // { payee, categoryName, ids }
  const [bulkBusy, setBulkBusy] = useState(false)
  const [bulkNote, setBulkNote] = useState(null)

  useEffect(() => {
    if (!bulkNote) return undefined
    const t = setTimeout(() => setBulkNote(null), 4000)
    return () => clearTimeout(t)
  }, [bulkNote])

  const markAsTransfer = useTransactionStore((state) => state.markAsTransfer)
  const unlinkTransfer = useTransactionStore((state) => state.unlinkTransfer)

  // One picker sets a category or marks the row as a transfer with another
  // account. Picking a category on a transfer undoes the transfer first.
  const handlePick = async (txn, value) => {
    if (typeof value === 'string' && value.startsWith(TRANSFER_PREFIX)) {
      const toId = value.slice(TRANSFER_PREFIX.length)
      const res = await markAsTransfer(txn.id, toId)
      const name = accountsById[toId]?.name || 'the other account'
      if (res?.success === false) setBulkNote(res.error || 'Could not mark that as a transfer.')
      else if (res?.paired) setBulkNote(`Linked with the matching row in ${name}. It's a transfer now, not income or spending.`)
      else setBulkNote(`Marked as a transfer with ${name}. When the matching row shows up there, mark it as a transfer too and the two link up.`)
      return
    }
    if (txn.transferAccountId) {
      const res = await unlinkTransfer(txn.id)
      if (res?.success === false) {
        setBulkNote(res.error || 'Could not undo the transfer.')
        return
      }
      if (!value) return
    }
    await handleCategorize(txn.id, value)
  }

  const handleCategorize = async (id, categoryId) => {
    const txn = transactions.find((t) => t.id === id)
    await categorizeTransaction(id, categoryId)
    if (!categoryId || !txn) return
    // Match on the name the user sees (payee) or the raw bank text (merchant),
    // so "Coffee Hut" finds rows whose bank text differs by store number.
    const payeeKey = normalizePayeeKey(txn.payee)
    const merchantKey = normalizePayeeKey(txn.merchant)
    if (!payeeKey && !merchantKey) return
    const others = useTransactionStore
      .getState()
      .transactions.filter(
        (t) =>
          t.id !== id &&
          !t.categoryId &&
          !t.excludeFromBudget &&
          !t.transferAccountId &&
          !t.isSplit &&
          ((payeeKey && normalizePayeeKey(t.payee) === payeeKey) ||
            (merchantKey && normalizePayeeKey(t.merchant) === merchantKey))
      )
    if (others.length === 0) {
      setPayeePrompt(null)
      return
    }
    const cat = categories.find((c) => c.id === categoryId)
    setPayeePrompt({
      payee: txn.payee || txn.merchant,
      categoryId,
      categoryName: cat?.name || 'this category',
      ids: others.map((t) => t.id),
    })
  }

  const applyPayeePrompt = async () => {
    if (!payeePrompt) return
    setBulkBusy(true)
    for (const tid of payeePrompt.ids) {
      await categorizeTransaction(tid, payeePrompt.categoryId, { skipRuleUpsert: true })
    }
    setBulkBusy(false)
    setBulkNote(
      `Categorized ${payeePrompt.ids.length} more from ${payeePrompt.payee} as ${payeePrompt.categoryName}.`
    )
    setPayeePrompt(null)
  }

  const selectedTxns = transactions.filter((t) => selectedIds.includes(t.id))

  const bulkCategorize = async (categoryId) => {
    const eligible = selectedTxns.filter((t) => !t.transferAccountId && !t.isSplit)
    setBulkBusy(true)
    for (const t of eligible) {
      await categorizeTransaction(t.id, categoryId, { skipRuleUpsert: true })
    }
    setBulkBusy(false)
    const cat = categories.find((c) => c.id === categoryId)
    const skipped = selectedTxns.length - eligible.length
    setBulkNote(
      `Categorized ${eligible.length} as ${cat?.name || 'that category'}` +
        (skipped ? `. Skipped ${skipped} transfer${skipped === 1 ? '' : 's'} or split${skipped === 1 ? '' : 's'}.` : '.')
    )
    setSelectedIds([])
  }

  const bulkClear = async () => {
    const toClear = selectedTxns.filter((t) => !t.cleared && !t.transferAccountId)
    setBulkBusy(true)
    for (const t of toClear) await toggleCleared(t.id)
    setBulkBusy(false)
    setBulkNote(`Cleared ${toClear.length} transaction${toClear.length === 1 ? '' : 's'}.`)
    setSelectedIds([])
  }

  // Mark every selected spending transaction as an experience; if all already are, unmark them.
  async function bulkExperience() {
    const picked = selectedTxns.filter(canMarkExperience)
    if (picked.length === 0) {
      setBulkNote('Only spending can count as an experience.')
      return
    }
    const allOn = picked.every((t) => isExperience(t, experienceMarks))
    let marks = { ...experienceMarks.txnMarks }
    for (const t of picked) {
      if (isExperience(t, { ...experienceMarks, txnMarks: marks }) === allOn) {
        marks = toggleExperienceMark(t, { ...experienceMarks, txnMarks: marks })
      }
    }
    setBulkBusy(true)
    await experienceMarks.save({ experienceTxns: marks })
    setBulkBusy(false)
    setBulkNote(`${allOn ? 'Unmarked' : 'Marked'} ${picked.length} as experience${picked.length === 1 ? '' : 's'}.`)
    setSelectedIds([])
  }

  // Mark every selected piece of spending as reimbursable; if all already are, unmark them.
  async function bulkReimbursable() {
    const picked = selectedTxns.filter((t) => t.reimbursable || canBeReimbursable(t))
    if (picked.length === 0) {
      setBulkNote('Only spending in a budgeted account can be reimbursable.')
      return
    }
    const allOn = picked.every((t) => t.reimbursable)
    setBulkBusy(true)
    const result = await setReimbursable(
      picked.map((t) => t.id),
      !allOn
    )
    setBulkBusy(false)
    if (!result?.success) {
      setBulkNote(result?.error || 'Could not save.')
      return
    }
    setBulkNote(
      `${allOn ? 'Unmarked' : 'Marked'} ${result.count} as reimbursable` +
        (allOn ? '.' : '. They stay out of reports, and a payback covers whatever category they sit in.')
    )
    setSelectedIds([])
  }

  return (
    <div>
      {reimburseDialogs}
      {selectedIds.length > 0 && (
        <BulkBar
          count={selectedIds.length}
          categories={categories}
          onCategorize={bulkCategorize}
          onClear={bulkClear}
          onExperience={bulkExperience}
          onReimbursable={reimbursementsReady ? bulkReimbursable : null}
          onDone={() => setSelectedIds([])}
          busy={bulkBusy}
        />
      )}
      {payeePrompt && (
        <div
          className="flex flex-wrap items-center gap-2 border-b border-border-hairline bg-primary/10 px-3 py-2 text-body-sm text-on-surface"
          role="status"
          data-testid="payee-prompt"
        >
          <span className="min-w-0 flex-1">
            {payeePrompt.ids.length} more from <strong>{payeePrompt.payee}</strong>{' '}
            {payeePrompt.ids.length === 1 ? 'is' : 'are'} uncategorized. Use {payeePrompt.categoryName} for{' '}
            {payeePrompt.ids.length === 1 ? 'it' : 'them'} too?
          </span>
          <button type="button" className="btn btn-primary btn-sm" onClick={applyPayeePrompt} disabled={bulkBusy}>
            Apply to {payeePrompt.ids.length}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPayeePrompt(null)}>
            Not now
          </button>
        </div>
      )}
      {bulkNote && (
        <p role="status" className="border-b border-border-hairline bg-primary/10 px-3 py-2 text-body-sm text-primary">
          {bulkNote}
        </p>
      )}

      <ul className="divide-y divide-border-hairline md:hidden">
        {filtered.length === 0 && (
          <li className="px-4 py-10 text-center text-body-sm text-on-surface-variant">
            No transactions here yet. Add one, or import from your bank.
          </li>
        )}
        {filtered.map((txn) => (
          <TransactionCard
            onSetForNextMonth={setForNextMonth}
            key={txn.id}
            txn={txn}
            accountsById={accountsById}
            categories={categories}
            selected={selectedIds.includes(txn.id)}
            onToggleSelected={toggleSelected}
            onCategorize={handleCategorize}
            onPick={handlePick}
            transferAccounts={transferTargets(txn, accounts)}
            onToggleCleared={toggleCleared}
            onDelete={handleDelete}
            onReimburse={openReimburse}
          />
        ))}
      </ul>

    <div className="hidden overflow-x-auto md:block">
      {/* Fixed layout: every column but Payee has a set width, so the table fits the
          page and the clear toggle never needs a sideways scroll to reach. */}
      <table className="w-full min-w-[40rem] table-fixed border-collapse text-body-sm">
        <thead>
          <tr className="border-b border-border-hairline text-left text-label-md font-medium text-on-surface-variant">
            <th className="w-8 px-2 py-2.5">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={toggleAll}
                aria-label="Select all"
                className="accent-primary"
              />
            </th>
            {SORTABLE_COLUMNS.filter((c) => !c.singleAccount || singleAccount).map((column) => (
              <SortableTh
                key={column.key}
                column={column}
                sortKey={sortKey}
                sortDir={sortDir}
                onSort={handleSort}
              />
            ))}
            <th className={ACTIONS_COL_CLASS} aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {filtered.length === 0 && (
            <tr>
              <td
                colSpan={singleAccount ? 10 : 9}
                className="px-4 py-12 text-center text-body-sm text-on-surface-variant"
              >
                No transactions here yet. Add one, or import from your bank.
              </td>
            </tr>
          )}
          {filtered.map((txn) => {
            const accountBalance = runningBalances[txn.id] ?? null
            return (
              <TransactionRow
                key={txn.id}
                txn={txn}
                accountsById={accountsById}
                categories={categories}
                selected={selectedIds.includes(txn.id)}
                splitOpen={splitOpenId === txn.id}
                accountBalance={accountBalance}
                showAccount={!singleAccount}
                showBalance={singleAccount}
                onSetForNextMonth={setForNextMonth}
                onToggleSelected={toggleSelected}
                onToggleSplit={toggleSplit}
                onCategorize={handleCategorize}
                onPick={handlePick}
                transferAccounts={transferTargets(txn, accounts)}
                onRenamePayee={renamePayee}
                onUpdateMemo={updateMemo}
                onToggleCleared={toggleCleared}
                onSetSplits={setSplits}
                onClearSplits={clearSplits}
                onDelete={handleDelete}
                onReimburse={openReimburse}
              />
            )
          })}
        </tbody>
      </table>
    </div>
    </div>
  )
}
