import { useEffect, useMemo, useRef, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useBudgetStore } from '../../store/budgetStore'
import { useTransactionStore } from '../../store/transactionStore'
import {
  buildCategoryTree,
  getLeafCategories,
  getCategoryRole,
  isBudgetParent,
  isUnderSavingsGoals,
} from '../../lib/categories'
import CategoryForm from '../Categories/CategoryForm'
import TargetModal from './TargetModal'
import MoveMoneyModal from './MoveMoneyModal'
import ActivityDetailModal from './ActivityDetailModal'
import Icon from '../ui/Icon'
import { listActivityLines } from '../../lib/budgetMath'
import { formatMonthLabel, money } from '../../lib/money'
import { openingMonth } from '../../lib/txnKinds'
import { availableStatus, PILL_CLASSES } from '../../lib/targetStatus'

function statusText(available) {
  if (available < 0) return 'text-status-error'
  if (available === 0) return 'text-on-surface-variant'
  return 'text-status-success'
}

// Was whole dollars with no thousands separator ("$10100"); now "$10,100.00".
function formatSignedDollars(n) {
  return money(n)
}

/**
 * Account Balance column:
 * - Linked / CC payment category → real account balance
 * - Savings goals → envelope available (parked savings)
 * - Other expenses → carryover (bill rollover into this month)
 */
function categoryAccountBalance({
  category,
  categories,
  accounts,
  getAvailableFor,
  getCarryoverFor,
}) {
  if (!category || category.type === 'income') return null

  if (category.linkedAccountId) {
    const acct = accounts.find((a) => a.id === category.linkedAccountId)
    return acct ? Number(acct.balance) || 0 : 0
  }

  const ccAcct = accounts.find((a) => a.creditCardCategoryId === category.id)
  if (ccAcct) return Number(ccAcct.balance) || 0

  const children = categories.filter((c) => c.parentId === category.id)
  if (children.length > 0) {
    return children.reduce((sum, child) => {
      const bal = categoryAccountBalance({
        category: child,
        categories,
        accounts,
        getAvailableFor,
        getCarryoverFor,
      })
      return sum + (bal == null ? 0 : bal)
    }, 0)
  }

  if (isUnderSavingsGoals(categories, category)) {
    return getAvailableFor(category.id)
  }

  return getCarryoverFor(category.id)
}

/**
 * An Assigned box. What you type stays in this cell until Enter or you click
 * away, so a keystroke only redraws the box. It used to live in the table's
 * state, which redrew every row and recomputed every balance on each key.
 */
function MoneyCell({ categoryId, budgeted, editable, onSave }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const done = useRef(false)

  if (!editable) {
    return (
      <span className="text-body-sm font-semibold text-on-surface">
        {money(budgeted)}
      </span>
    )
  }

  const finish = async (save) => {
    if (done.current) return
    done.current = true
    setEditing(false)
    const amount = parseFloat(value) || 0
    if (save && Math.abs(amount - (Number(budgeted) || 0)) >= 0.005) {
      await onSave(categoryId, amount)
    }
  }

  if (editing) {
    return (
      <input
        autoFocus
        type="number"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') finish(true)
          if (e.key === 'Escape') finish(false)
        }}
        className="w-20 rounded border border-primary bg-surface-base px-1 py-0.5 text-center text-body-sm font-medium text-on-surface outline-none"
      />
    )
  }

  return (
    <button
      type="button"
      onClick={() => {
        done.current = false
        setValue(String(budgeted))
        setEditing(true)
      }}
      className="inline-flex cursor-text items-center rounded border border-transparent px-1.5 py-0.5 text-body-sm font-medium text-on-surface hover:border-border-hairline hover:bg-surface-container"
    >
      <span>{money(budgeted)}</span>
    </button>
  )
}

/** Visible flat rows from a category list + expanded map (supports 3 levels). */
function flattenVisible(categories, expandedGroups) {
  const tree = buildCategoryTree(categories, 'expense')
  const rows = []

  const walk = (nodes, depth) => {
    for (const node of nodes) {
      const role = getCategoryRole(categories, node)
      const hasChildren = node.children.length > 0
      rows.push({
        id: node.id,
        category: node,
        depth,
        role,
        isGroup: hasChildren || role === 'group' || role === 'parent',
      })
      if (hasChildren && expandedGroups[node.id] !== false) {
        walk(node.children, depth + 1)
      }
    }
  }

  walk(tree, 0)
  return rows
}

/**
 * Rebuild sort order from a flat visible order while preserving parent links
 * (parent → group → category nesting).
 */
function layoutFromFlatIds(flatIds, categories) {
  const byId = Object.fromEntries(categories.map((c) => [c.id, { ...c }]))
  const orderIndex = Object.fromEntries(flatIds.map((id, i) => [id, i]))
  const byParent = new Map()

  for (const id of flatIds) {
    const cat = byId[id]
    if (!cat || cat.type !== 'expense' || isBudgetParent(cat)) continue
    const p = cat.parentId || null
    if (!byParent.has(p)) byParent.set(p, [])
    byParent.get(p).push(id)
  }

  for (const ids of byParent.values()) {
    ids.sort((a, b) => (orderIndex[a] ?? 0) - (orderIndex[b] ?? 0))
    ids.forEach((id, i) => {
      byId[id].sortOrder = (i + 1) * 10
    })
  }

  return Object.values(byId)
}

export function CategoryRowContent({
  category,
  depth,
  role,
  isGroup,
  expanded,
  onToggleExpand,
  budgeted,
  activity,
  available,
  accountBalance,
  carryover,
  creditOverspend = 0,
  funding = null,
  hasTarget,
  onSaveBudget,
  manageMode,
  onEditCategory,
  onAddChild,
  onOpenTarget,
  onCover,
  onOpenActivity,
  dragHandleProps,
  isOverlay = false,
  // The Default budget page: only the planned amount, no month to show.
  planOnly = false,
}) {
  const isParent = role === 'parent'
  const isLeaf = role === 'category'
  const pad = depth === 0 ? '' : depth === 1 ? 'pl-2 sm:pl-5' : 'pl-4 sm:pl-10'

  const rowBg = isParent
    ? 'mt-3 bg-surface-container'
    : isGroup
      ? 'bg-surface-container/40'
      : 'hover:bg-surface-container/60'

  const nameClass = isParent
    ? 'font-semibold text-on-surface'
    : isGroup
      ? 'font-semibold text-on-surface'
      : 'font-medium text-on-surface'

  const canEditName = manageMode && !isOverlay && !isParent
  // Overspent only on a credit card: it becomes card debt rather than coming
  // out of next month, so it shows amber instead of red.
  const creditOnly = available < 0 && creditOverspend > 0 && creditOverspend >= -available - 0.005
  const availableTitle = [
    'Left in this category this month',
    carryover > 0 ? `${money(carryover)} rolled in from last month` : null,
    creditOverspend > 0 ? `${money(creditOverspend)} overspent on a credit card` : null,
    accountBalance != null && category.isCcPayment ? `Card balance ${money(accountBalance)}` : null,
  ]
    .filter(Boolean)
    .join('. ')
  // A card payment row says what the card owes, so its Available (money set
  // aside) and the card balance aren't confused for each other.
  const cardOwed =
    category.isCcPayment && !isGroup && !manageMode && !isOverlay && accountBalance != null
      ? Math.abs(accountBalance)
      : null
  const cardShort = cardOwed != null ? Math.max(0, Math.round((cardOwed - available) * 100) / 100) : 0
  const canDrag = manageMode && !isParent
  const showPill = !isGroup && !manageMode && !isOverlay && !planOnly
  const pill = showPill ? availableStatus({ available, creditOnly, ...(funding || {}) }) : null
  const canAddChild = manageMode && isGroup && !isOverlay && !isParent

  return (
    <div
      className={`grid grid-cols-12 items-center rounded-md py-1.5 ${rowBg} ${
        isOverlay
          ? 'rounded-lg border border-border-hairline bg-surface-container-high shadow-xl ring-1 ring-primary/40'
          : ''
      }`}
    >
      <div className={`col-span-6 sm:col-span-6 flex min-w-0 items-center gap-0.5 ${pad}`}>
        {canDrag ? (
          <button
            type="button"
            className="flex h-6 w-6 cursor-grab items-center justify-center rounded text-on-surface-variant active:cursor-grabbing hover:bg-surface-container hover:text-on-surface"
            title="Drag to reorder"
            aria-label={`Drag ${category.name}`}
            {...dragHandleProps}
          >
            <Icon name="menu" className="text-[16px]" />
          </button>
        ) : manageMode ? (
          <span className="w-6" />
        ) : null}

        {isGroup ? (
          <button
            type="button"
            onClick={() => onToggleExpand?.(category.id)}
            className="flex h-6 w-6 items-center justify-center rounded text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
            aria-label={expanded ? 'Collapse group' : 'Expand group'}
          >
            <Icon
              name={expanded ? 'expand_more' : 'chevron_right'}
              className="text-[18px]"
            />
          </button>
        ) : (
          <span className="w-6" />
        )}

        {!isParent && category.emoji && (
          <span className="w-5 text-center text-[13px] leading-none" aria-hidden>
            {category.emoji}
          </span>
        )}

        {canEditName ? (
          <button
            type="button"
            onClick={() => onEditCategory(category)}
            className={`min-w-0 truncate rounded px-1 text-left text-body-sm hover:bg-surface-container ${nameClass}`}
            title="Edit category"
          >
            {category.name}
          </button>
        ) : isGroup ? (
          <span className={`min-w-0 truncate text-body-sm ${nameClass}`}>
            {category.name}
          </span>
        ) : (
          <button
            type="button"
            onClick={() => onOpenTarget?.(category)}
            className="flex min-w-0 items-center gap-0.5 truncate rounded px-1 text-left text-body-sm font-medium text-on-surface hover:bg-surface-container"
            title="Set target"
          >
            <span className="truncate">{category.name}</span>
            {hasTarget && (
              <Icon name="flag" className="shrink-0 text-[12px] text-sage-accent" />
            )}
          </button>
        )}

        {cardOwed != null && (
          <span
            className={`ml-1 shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 text-label-sm font-medium tabular-nums ${
              cardShort > 0
                ? 'bg-status-warning/10 text-status-warning'
                : 'hidden bg-surface-container text-on-surface-variant sm:inline'
            }`}
            title={
              cardShort > 0
                ? `The card balance is ${money(cardOwed)}, ${money(cardShort)} more than this category holds.`
                : `The card balance is ${money(cardOwed)}. This category holds enough to pay it.`
            }
            data-testid="card-owed"
          >
            {cardShort > 0 ? `${money(cardShort)} short` : `Owe ${money(cardOwed)}`}
          </span>
        )}

        {canAddChild && (
          <button
            type="button"
            onClick={() => onAddChild(category.id)}
            className="ml-auto flex h-6 w-6 items-center justify-center rounded text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
            title="Add category"
            aria-label={`Add category under ${category.name}`}
          >
            <Icon name="add" className="text-[14px]" />
          </button>
        )}
      </div>

      <div className="col-span-3 sm:col-span-2 text-center">
        {isOverlay ? (
          <span className="text-body-sm font-medium text-on-surface">
            {money(budgeted)}
          </span>
        ) : (
          <MoneyCell
            categoryId={category.id}
            budgeted={budgeted}
            editable={isLeaf && !manageMode}
            onSave={onSaveBudget}
          />
        )}
      </div>
      <div className="hidden sm:block sm:col-span-2 text-center text-body-sm text-on-surface-variant">
        {planOnly ? null : !isOverlay && !manageMode && activity !== 0 ? (
          <button
            type="button"
            onClick={() => onOpenActivity?.(category)}
            className="rounded px-1.5 py-0.5 tabular-nums text-on-surface-variant underline decoration-outline-variant decoration-dotted underline-offset-4 hover:bg-surface-container-high hover:text-on-surface"
            title="See what makes up this activity"
          >
            {formatSignedDollars(activity)}
          </button>
        ) : (
          <span className="tabular-nums">{formatSignedDollars(activity)}</span>
        )}
      </div>
      <div
        className={`col-span-3 sm:col-span-2 flex items-center justify-end gap-1 text-right text-body-sm font-medium ${
          creditOnly ? 'text-status-warning' : statusText(available)
        }`}
        title={planOnly ? undefined : availableTitle}
      >
        {planOnly ? null : pill && available < 0 ? (
          <button
            type="button"
            onClick={() => onCover?.(category)}
            className={`rounded-full px-2 py-0.5 text-body-sm font-medium tabular-nums ${PILL_CLASSES[pill.tone]}`}
            title={`${availableTitle}. Cover overspending.`}
            data-testid="available-pill"
            data-tone={pill.tone}
          >
            {formatSignedDollars(available)}
          </button>
        ) : pill ? (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 tabular-nums ${PILL_CLASSES[pill.tone]}`}
            title={`${pill.label}. ${availableTitle}`}
            data-testid="available-pill"
            data-tone={pill.tone}
          >
            {pill.check && (
              <>
                <Icon name="check_circle" className="text-[14px]" />
                <span className="sr-only">{pill.label}</span>
              </>
            )}
            {formatSignedDollars(available)}
          </span>
        ) : (
          <span className="px-2 py-0.5 tabular-nums">{formatSignedDollars(available)}</span>
        )}
      </div>
    </div>
  )
}

function SortableCategoryRow(props) {
  const { category, manageMode, role } = props
  const isParent = role === 'parent'
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: category.id, disabled: !manageMode || isParent })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.35 : 1,
    zIndex: isDragging ? 1 : undefined,
  }

  return (
    <div ref={setNodeRef} style={style} className="relative border-b border-border-hairline/60">
      <CategoryRowContent
        {...props}
        dragHandleProps={manageMode && !isParent ? { ...attributes, ...listeners } : {}}
      />
    </div>
  )
}

export default function BudgetAllocationTable() {
  const storeCategories = useTransactionStore((state) => state.categories)
  const accounts = useTransactionStore((state) => state.accounts)
  const transactions = useTransactionStore((state) => state.transactions)
  const splits = useTransactionStore((state) => state.splits)
  const createCategory = useTransactionStore((state) => state.createCategory)
  const updateCategory = useTransactionStore((state) => state.updateCategory)
  const deleteCategory = useTransactionStore((state) => state.deleteCategory)
  const applyCategoryLayout = useTransactionStore((state) => state.applyCategoryLayout)

  const updateBudget = useBudgetStore((state) => state.updateBudget)
  const getBudgetedFor = useBudgetStore((state) => state.getBudgetedFor)
  const getActivityFor = useBudgetStore((state) => state.getActivityFor)
  const getIncomeActivityFor = useBudgetStore((state) => state.getIncomeActivityFor)
  const getIncomeAvailableFor = useBudgetStore((state) => state.getIncomeAvailableFor)
  const getAvailableFor = useBudgetStore((state) => state.getAvailableFor)
  const getCarryoverFor = useBudgetStore((state) => state.getCarryoverFor)
  const getCreditOverspendFor = useBudgetStore((state) => state.getCreditOverspendFor)
  const getTargetFundingFor = useBudgetStore((state) => state.getTargetFundingFor)
  const getTargetFor = useBudgetStore((state) => state.getTargetFor)
  const getTotalBudgeted = useBudgetStore((state) => state.getTotalBudgeted)
  const getTotalActivity = useBudgetStore((state) => state.getTotalActivity)
  const getTotalAvailable = useBudgetStore((state) => state.getTotalAvailable)
  const copyFromLastMonth = useBudgetStore((state) => state.copyFromLastMonth)
  const editingDefaults = useBudgetStore((state) => state.editingDefaults)
  const setEditingDefaults = useBudgetStore((state) => state.setEditingDefaults)
  const getDefaultFor = useBudgetStore((state) => state.getDefaultFor)
  const updateDefault = useBudgetStore((state) => state.updateDefault)
  const saveMonthAsDefault = useBudgetStore((state) => state.saveMonthAsDefault)
  const applyDefaultsToMonth = useBudgetStore((state) => state.applyDefaultsToMonth)
  const filledFromDefaults = useBudgetStore((state) => state.filledFromDefaults)
  // Re-render when the default budget changes while it's being edited.
  const defaults = useBudgetStore((state) => state.defaults)
  const autoAssignUnderfunded = useBudgetStore((state) => state.autoAssignUnderfunded)
  const moveMoney = useBudgetStore((state) => state.moveMoney)
  const coverOverspending = useBudgetStore((state) => state.coverOverspending)
  const setTarget = useBudgetStore((state) => state.setTarget)
  const clearTarget = useBudgetStore((state) => state.clearTarget)
  const expandedGroups = useBudgetStore((state) => state.expandedGroups)
  const toggleGroup = useBudgetStore((state) => state.toggleGroup)
  const currentMonth = useBudgetStore((state) => state.currentMonth)
  const budgetStartMonth = useBudgetStore((state) => state.budgetStartMonth)
  // The Initial budget (month 0) is only for assigning the money you already
  // had: no income, targets, defaults or month before it to copy from.
  const isMonthZero = Boolean(budgetStartMonth) && currentMonth === openingMonth(budgetStartMonth)

  const [manageMode, setManageMode] = useState(false)
  const [draftCategories, setDraftCategories] = useState(null)
  const [panel, setPanel] = useState(null)
  const [flash, setFlash] = useState(null)
  const [activeId, setActiveId] = useState(null)
  const [saving, setSaving] = useState(false)
  const [toolbarBusy, setToolbarBusy] = useState(false)
  const [targetCategory, setTargetCategory] = useState(null)
  // Income rows take the whole first screen on a phone, so start them folded there.
  const [incomeOpen, setIncomeOpen] = useState(
    () => typeof window === 'undefined' || window.matchMedia('(min-width: 640px)').matches
  )
  const [moveModal, setMoveModal] = useState(null)
  const [activityCategory, setActivityCategory] = useState(null)

  const categories = draftCategories || storeCategories

  useEffect(() => {
    if (manageMode && draftCategories) {
      const draftIds = new Set(draftCategories.map((c) => c.id))
      const extras = storeCategories.filter((c) => !draftIds.has(c.id))
      if (extras.length > 0) {
        setDraftCategories([...draftCategories, ...extras])
      }
    }
  }, [storeCategories, manageMode, draftCategories])

  const budgetParents = useMemo(
    () =>
      categories.filter(
        (c) => c.type === 'expense' && isBudgetParent(c)
      ),
    [categories]
  )

  const groups = useMemo(
    () =>
      categories.filter(
        (c) => c.type === 'expense' && getCategoryRole(categories, c) === 'group'
      ),
    [categories]
  )

  const categoryParents = useMemo(
    () => [...groups, ...budgetParents.filter((p) => p.name === 'Savings Goals')],
    [groups, budgetParents]
  )

  const flatRows = useMemo(
    () => flattenVisible(categories, expandedGroups),
    [categories, expandedGroups]
  )
  const flatIds = flatRows.map((r) => r.id)

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    })
  )

  const activeRow = activeId ? flatRows.find((r) => r.id === activeId) : null

  const draftBudgetedFor = (categoryId) => {
    const children = categories.filter((c) => c.parentId === categoryId)
    if (children.length > 0) {
      return children.reduce((sum, child) => sum + draftBudgetedFor(child.id), 0)
    }
    return editingDefaults ? getDefaultFor(categoryId) : getBudgetedFor(categoryId)
  }

  // Always use store activity so direct group-tagged spend + children roll up.
  const draftActivityFor = (categoryId) => getActivityFor(categoryId)

  const draftAvailableFor = (categoryId) => getAvailableFor(categoryId)
  const draftCarryoverFor = (categoryId) => getCarryoverFor(categoryId)

  const draftAccountBalanceFor = (categoryId) => {
    const category = categories.find((c) => c.id === categoryId)
    if (!category) return null
    return categoryAccountBalance({
      category,
      categories,
      accounts,
      getAvailableFor,
      getCarryoverFor,
    })
  }

  const incomeLeaves = useMemo(
    () => getLeafCategories(categories, 'income'),
    [categories]
  )

  const incomeTotals = useMemo(() => {
    let expected = 0
    let received = 0
    for (const leaf of incomeLeaves) {
      expected += editingDefaults ? getDefaultFor(leaf.id) : getBudgetedFor(leaf.id)
      received += getIncomeActivityFor(leaf.id)
    }
    return { expected, received, extra: received - expected }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomeLeaves, getBudgetedFor, getIncomeActivityFor, editingDefaults, defaults])

  const leafCategories = useMemo(
    () => getLeafCategories(categories, 'expense'),
    [categories]
  )

  const handleCopyLastMonth = async () => {
    setToolbarBusy(true)
    const result = await copyFromLastMonth()
    setToolbarBusy(false)
    setFlash(result?.success ? 'Copied from last month' : result?.error || 'Copy failed')
  }

  const handleAutoAssign = async () => {
    setToolbarBusy(true)
    const result = await autoAssignUnderfunded()
    setToolbarBusy(false)
    setFlash(result?.success ? 'Assigned underfunded categories' : result?.error || 'Assign failed')
  }

  const handleCover = (category) => {
    const available = getAvailableFor(category.id)
    if (available >= 0) return
    setMoveModal({
      toCategoryId: category.id,
      amount: -available,
      categoryName: category.name,
    })
  }

  const handleOpenActivity = (category) => {
    setActivityCategory(category)
  }

  const activityLines = useMemo(() => {
    if (!activityCategory) return []
    const ids = []
    const walk = (id) => {
      ids.push(id)
      for (const child of categories.filter((c) => c.parentId === id)) {
        walk(child.id)
      }
    }
    walk(activityCategory.id)
    const splitsByTxn = {}
    for (const s of splits || []) {
      if (!splitsByTxn[s.transactionId]) splitsByTxn[s.transactionId] = []
      splitsByTxn[s.transactionId].push(s)
    }
    const outflowLines = listActivityLines({
      categoryIds: ids,
      month: currentMonth,
      transactions,
      splitsByTxn,
      categories,
    })

    // Savings: budgeted funding (+) nets against outflows (−)
    if (isUnderSavingsGoals(categories, activityCategory)) {
      const fundingLines = []
      for (const id of ids) {
        const leaf = categories.find((c) => c.id === id)
        if (!leaf || categories.some((c) => c.parentId === id)) continue
        const budgeted = getBudgetedFor(id, currentMonth)
        if (budgeted <= 0) continue
        fundingLines.push({
          id: `budgeted:${id}`,
          transactionId: null,
          date: `${currentMonth}-01`,
          payee: 'Budgeted',
          account: '',
          amount: budgeted,
          categoryId: id,
          categoryName: leaf.name,
          isSplit: false,
          isBudgeted: true,
        })
      }
      const outflowAsNeg = outflowLines.map((line) => ({
        ...line,
        amount: -Math.abs(Number(line.amount) || 0),
      }))
      return [...fundingLines, ...outflowAsNeg]
    }

    return outflowLines
  }, [
    activityCategory,
    categories,
    transactions,
    splits,
    currentMonth,
    getBudgetedFor,
  ])

  const handleSaveBudget = async (categoryId, amount) => {
    const result = editingDefaults
      ? await updateDefault(categoryId, amount)
      : await updateBudget(categoryId, amount)
    if (result && !result.success) setFlash(result.error || 'Save failed')
  }

  const handleSaveAsDefault = async () => {
    if (!window.confirm('Make this month’s assigned amounts the default budget? New months start from it; months already started keep theirs.')) return
    setToolbarBusy(true)
    const result = await saveMonthAsDefault()
    setToolbarBusy(false)
    setFlash(result?.success ? 'Saved this month as your default budget' : result?.error || 'Save failed')
  }

  const handleUseDefaults = async () => {
    if (!window.confirm('Set this month’s assigned amounts to your default budget? Amounts you changed this month are replaced.')) return
    setToolbarBusy(true)
    const result = await applyDefaultsToMonth()
    setToolbarBusy(false)
    setFlash(result?.success ? 'This month now uses your default budget' : result?.error || 'Could not apply defaults')
  }

  // Leaving the budget page ends default editing, so a later visit shows the month.
  useEffect(() => () => {
    useBudgetStore.setState({ editingDefaults: false })
  }, [])

  const handleToggleDefaults = async () => {
    setToolbarBusy(true)
    await setEditingDefaults(!editingDefaults)
    setToolbarBusy(false)
    setFlash(null)
  }

  const enterManageMode = () => {
    setDraftCategories(storeCategories.map((c) => ({ ...c })))
    setManageMode(true)
    setFlash(null)
  }

  const handleSave = async () => {
    if (!draftCategories) {
      setManageMode(false)
      return
    }
    setSaving(true)
    const layout = draftCategories
      .filter((c) => c.type === 'expense' && !isBudgetParent(c))
      .map((c) => ({
        id: c.id,
        parentId: c.parentId ?? null,
        sortOrder: c.sortOrder,
      }))
    const result = await applyCategoryLayout(layout)
    setSaving(false)
    if (!result.success) {
      setFlash(result.error)
      return
    }
    setDraftCategories(null)
    setPanel(null)
    setActiveId(null)
    setManageMode(false)
    setFlash(null)
  }

  const handleDragStart = (event) => {
    const row = flatRows.find((r) => r.id === event.active.id)
    if (row?.role === 'parent') return
    setActiveId(event.active.id)
  }

  const handleDragOver = (event) => {
    const { active, over } = event
    if (!over || active.id === over.id || !draftCategories) return

    const activeRowLocal = flatRows.find((r) => r.id === active.id)
    const overRow = flatRows.find((r) => r.id === over.id)
    if (activeRowLocal?.role === 'parent' || overRow?.role === 'parent') return

    setDraftCategories((prev) => {
      const rows = flattenVisible(prev, expandedGroups)
      const ids = rows.map((r) => r.id)
      const from = ids.indexOf(active.id)
      const to = ids.indexOf(over.id)
      if (from < 0 || to < 0 || from === to) return prev
      const nextIds = arrayMove(ids, from, to)
      return layoutFromFlatIds(nextIds, prev)
    })
  }

  const handleDragEnd = () => {
    setActiveId(null)
  }

  const handleCreate = async (values) => {
    const role = panel?.addRole || 'category'
    const result = await createCategory({
      ...values,
      type: values.type || 'expense',
      parentId: values.parentId ?? panel?.parentId ?? null,
      role: values.type === 'income' ? undefined : role,
    })
    if (result.success) {
      setPanel(null)
      setFlash(
        values.type === 'income'
          ? 'Income category added'
          : role === 'group'
            ? 'Group added'
            : 'Category added'
      )
      if (result.category) {
        setDraftCategories((prev) =>
          prev ? [...prev, result.category] : [result.category]
        )
        if (result.category.parentId) {
          useBudgetStore.setState((state) => ({
            expandedGroups: {
              ...state.expandedGroups,
              [result.category.parentId]: true,
            },
          }))
        }
      }
    }
    return result
  }

  const handleUpdate = async (values) => {
    if (panel?.category && isBudgetParent(panel.category)) {
      return { success: false, error: 'System budget parents cannot be edited.' }
    }
    const result = await updateCategory(panel.category.id, values)
    if (result.success) {
      setPanel(null)
      setFlash('Category updated')
      if (result.category) {
        setDraftCategories((prev) =>
          prev
            ? prev.map((c) => (c.id === result.category.id ? result.category : c))
            : prev
        )
      }
    }
    return result
  }

  const handleDeleteFromEdit = async () => {
    if (!panel?.category) return
    if (isBudgetParent(panel.category)) {
      setFlash('System budget parents cannot be deleted.')
      return
    }
    if (
      !window.confirm(
        `Remove "${panel.category.name}"? Transactions keep their history; this category will be unassigned.`
      )
    ) {
      return
    }
    const result = await deleteCategory(panel.category.id)
    if (!result.success) {
      setFlash(result.error)
      return
    }
    const removedId = panel.category.id
    setDraftCategories((prev) => (prev ? prev.filter((c) => c.id !== removedId) : prev))
    setPanel(null)
    setFlash(`Removed ${panel.category.name}`)
  }

  const totalBudgeted = getTotalBudgeted()
  const defaultExpenseTotal = leafCategories.reduce((sum, c) => sum + Number(defaults[c.id] || 0), 0)
  const totalActivity = getTotalActivity()
  const totalAvailable = getTotalAvailable()
  const rowProps = (row) => ({
    category: row.category,
    depth: row.depth,
    role: row.role,
    isGroup: row.isGroup,
    expanded: expandedGroups[row.id] !== false,
    onToggleExpand: toggleGroup,
    budgeted: draftBudgetedFor(row.id),
    activity: draftActivityFor(row.id),
    available: draftAvailableFor(row.id),
    accountBalance: draftAccountBalanceFor(row.id),
    carryover: draftCarryoverFor(row.id),
    creditOverspend: row.isGroup ? 0 : getCreditOverspendFor(row.id),
    funding: row.isGroup ? null : getTargetFundingFor(row.id),
    hasTarget: Boolean(getTargetFor(row.id)),
    planOnly: editingDefaults,
    onSaveBudget: handleSaveBudget,
    manageMode,
    onEditCategory: (cat) => {
      if (isBudgetParent(cat)) {
        setFlash('System budget parents cannot be edited.')
        return
      }
      setPanel({ mode: 'edit', category: cat })
    },
    onAddChild: (parentId) =>
      setPanel({
        mode: 'add',
        addRole: 'category',
        parentId,
        category: { emoji: '📁', type: 'expense', parentId },
      }),
    onOpenTarget: (cat) => setTargetCategory(cat),
    onCover: handleCover,
    onOpenActivity: handleOpenActivity,
  })

  const panelParents =
    panel?.addRole === 'group'
      ? budgetParents.filter((p) => p.name !== 'Savings Goals')
      : categoryParents

  return (
    <div className="card flex flex-col p-3 sm:p-4">
      {flash && <p className="mb-2 text-label-md text-sage-accent">{flash}</p>}

      {manageMode && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-2 py-1.5">
          <p className="text-label-md text-on-surface">
            Editing categories — drag groups and categories to reorder. Parents (Needs, Wants,
            Savings Goals, Other) stay fixed.
          </p>
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() =>
                setPanel({
                  mode: 'add',
                  addRole: 'group',
                  parentId: budgetParents.find((p) => p.name === 'Needs')?.id ?? null,
                  category: { emoji: '📂', type: 'expense' },
                })
              }
              className="inline-flex items-center gap-1 rounded-lg border border-border-hairline bg-surface-base px-space-sm py-1 text-label-md font-semibold text-on-surface hover:bg-surface-container"
            >
              <Icon name="create_new_folder" className="text-[14px]" />
              Add group
            </button>
            <button
              type="button"
              onClick={() =>
                setPanel({
                  mode: 'add',
                  addRole: 'category',
                  parentId: groups[0]?.id ?? null,
                  category: { emoji: '📁', type: 'expense' },
                })
              }
              className="inline-flex items-center gap-1 rounded-lg bg-primary px-space-sm py-1 text-label-md font-semibold text-on-primary"
            >
              <Icon name="add" className="text-[14px]" />
              Add category
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="rounded-lg bg-sage-accent px-space-sm py-1 text-label-md font-semibold text-on-primary disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      )}

      {!manageMode && editingDefaults && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-2 py-1.5">
          <p className="text-label-md text-on-surface" data-testid="default-budget-banner">
            Your plan for a normal month. Every month starts with these as Assigned, the first month too.
            Changes you make inside a month stay in that month.
          </p>
          <button type="button" onClick={handleToggleDefaults} disabled={toolbarBusy} className="btn btn-primary btn-sm">
            Done
          </button>
        </div>
      )}

      {!manageMode && !editingDefaults && !isMonthZero && filledFromDefaults[currentMonth] && (
        <p className="mb-2 text-label-md text-on-surface-variant">
          This month started from your default budget. Changes here stay in this month.
        </p>
      )}

      {!manageMode && !editingDefaults && (
        <div className="mb-2 flex flex-wrap items-center gap-1">
          {!isMonthZero && (
            <>
              <button
                type="button"
                onClick={handleUseDefaults}
                disabled={toolbarBusy}
                className="btn btn-secondary btn-sm"
              >
                Use default budget
              </button>
              <button
                type="button"
                onClick={handleSaveAsDefault}
                disabled={toolbarBusy}
                className="btn btn-secondary btn-sm"
              >
                Save as default
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleToggleDefaults}
            disabled={toolbarBusy}
            className="btn btn-secondary btn-sm"
            data-testid="open-default-budget"
          >
            Default budget
          </button>
          {!isMonthZero && (
            <>
              <button
                type="button"
                onClick={handleCopyLastMonth}
                disabled={toolbarBusy}
                className="btn btn-secondary btn-sm"
              >
                Copy last month
              </button>
              <button
                type="button"
                onClick={handleAutoAssign}
                disabled={toolbarBusy}
                className="btn btn-secondary btn-sm"
              >
                Auto-Assign underfunded
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setMoveModal({})}
            disabled={toolbarBusy}
            className="btn btn-secondary btn-sm"
          >
            Move money
          </button>
        </div>
      )}

      {panel && manageMode && (
        <div className="mb-2 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-body-md font-semibold text-on-surface">
              {panel.mode === 'add'
                ? panel.addRole === 'group'
                  ? 'Add group'
                  : 'Add category'
                : `Edit ${panel.category?.name}`}
            </h3>
            {panel.mode === 'edit' && !isBudgetParent(panel.category) && (
              <button
                type="button"
                onClick={handleDeleteFromEdit}
                className="inline-flex items-center gap-1 rounded-lg px-space-sm py-0.5 text-label-md text-status-error hover:bg-status-error/10"
              >
                <Icon name="delete" className="text-[14px]" />
                Delete
              </button>
            )}
          </div>
          <CategoryForm
            key={panel.category?.id || `add-${panel.addRole}-${panel.parentId || 'root'}`}
            initial={
              panel.mode === 'edit'
                ? panel.category
                : {
                    emoji: panel.addRole === 'group' ? '📂' : '📁',
                    type: panel.category?.type || 'expense',
                    parentId: panel.parentId,
                    name: panel.category?.name,
                  }
            }
            parents={panelParents}
            categories={categories}
            addRole={panel.mode === 'add' ? panel.addRole : undefined}
            includeIncomeGroup={panel.mode === 'add' && panel.addRole === 'category'}
            showType={false}
            allowParentChange={
              panel.mode === 'add' || !isBudgetParent(panel.category)
            }
            onSubmit={panel.mode === 'add' ? handleCreate : handleUpdate}
            onCancel={() => setPanel(null)}
            submitLabel={
              panel.mode === 'add'
                ? panel.addRole === 'group'
                  ? 'Add group'
                  : 'Add category'
                : 'Save changes'
            }
          />
        </div>
      )}

      <div className="grid grid-cols-12 items-center border-b border-border-hairline pb-2 text-label-md font-medium text-on-surface-variant">
        <div className="col-span-6 sm:col-span-6 flex items-center gap-1">
          <span>Category</span>
          <button
            type="button"
            onClick={() => (manageMode ? handleSave() : enterManageMode())}
            className={`flex h-6 w-6 items-center justify-center rounded transition-colors ${
              manageMode
                ? 'bg-primary/15 text-primary'
                : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
            }`}
            title={manageMode ? 'Save category changes' : 'Edit categories'}
            aria-label={manageMode ? 'Save category changes' : 'Edit categories'}
            aria-pressed={manageMode}
          >
            <Icon name="edit" className="text-[14px]" />
          </button>
        </div>
        <div className="col-span-3 sm:col-span-2 text-center">{editingDefaults ? 'Default' : 'Assigned'}</div>
        <div className="hidden sm:block sm:col-span-2 text-center">{editingDefaults ? '' : 'Activity'}</div>
        <div
          className="col-span-3 sm:col-span-2 text-right"
          title={
            isMonthZero
              ? `Carries into ${formatMonthLabel(budgetStartMonth)}`
              : 'Left in category this month'
          }
        >
          {editingDefaults ? '' : 'Available'}
        </div>
      </div>

      {/* Income: expected vs received so leftovers can be assigned below. The Initial budget has no income. */}
      {(!isMonthZero || editingDefaults) && (
      <div className="mb-1 flex flex-col border-b border-border-hairline pb-1">
        <div className="grid grid-cols-12 items-center rounded-md bg-surface-container py-1.5">
          <div className="col-span-6 flex items-center gap-1 pl-0 sm:col-span-6">
            <button
              type="button"
              onClick={() => setIncomeOpen((v) => !v)}
              className="flex h-6 w-6 items-center justify-center rounded text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
              aria-label={incomeOpen ? 'Collapse income' : 'Expand income'}
              aria-expanded={incomeOpen}
            >
              <Icon name={incomeOpen ? 'expand_more' : 'chevron_right'} className="text-[18px]" />
            </button>
            <span className="font-semibold text-on-surface">
              Income
            </span>
            <span className="ml-2 hidden text-label-sm font-normal normal-case tracking-normal text-on-surface-variant sm:inline">
              Expected vs received
            </span>
          </div>
          <div className="col-span-3 sm:col-span-2 text-center text-body-sm font-semibold text-on-surface">
            {money(incomeTotals.expected)}
          </div>
          <div className="hidden sm:block sm:col-span-2 text-center text-body-sm text-on-surface-variant">
            {editingDefaults ? '' : money(incomeTotals.received)}
          </div>
          <div
            className={`col-span-3 sm:col-span-2 pr-2 text-right text-body-sm font-medium ${
              Math.abs(incomeTotals.extra) < 0.005
                ? 'text-on-surface-variant'
                : incomeTotals.extra > 0
                  ? 'text-status-success'
                  : 'text-status-error'
            }`}
            title="Received − expected"
          >
            {editingDefaults ? null : (
              <>
                {Math.abs(incomeTotals.extra) < 0.005 ? '' : incomeTotals.extra < 0 ? '\u2212' : '+'}
                {money(Math.abs(incomeTotals.extra))}
              </>
            )}
          </div>
        </div>
        {incomeOpen && incomeLeaves.length === 0 && (
          <p className="py-2 pl-12 text-body-sm text-on-surface-variant">
            No income categories yet. Use Edit → Add category → Group: Income.
          </p>
        )}
        {incomeOpen && incomeLeaves.map((cat) => {
          const expected = editingDefaults ? getDefaultFor(cat.id) : getBudgetedFor(cat.id)
          const received = getIncomeActivityFor(cat.id)
          const extra = getIncomeAvailableFor(cat.id)
          return (
            <div
              key={`income-${cat.id}`}
              className="grid grid-cols-12 items-center py-1 pl-0"
            >
              <div className="col-span-6 flex min-w-0 items-center gap-0.5 pl-4 sm:col-span-6 sm:pl-10">
                <span className="text-sm leading-none" aria-hidden>
                  {cat.emoji || '💰'}
                </span>
                {manageMode ? (
                  <button
                    type="button"
                    onClick={() =>
                      setPanel({ mode: 'edit', category: cat })
                    }
                    className="min-w-0 truncate rounded px-1 text-left text-body-sm font-medium text-on-surface hover:bg-surface-container"
                  >
                    {cat.name}
                  </button>
                ) : (
                  <span className="min-w-0 truncate px-1 text-body-sm font-medium text-on-surface">
                    {cat.name}
                  </span>
                )}
              </div>
              <div className="col-span-3 sm:col-span-2 text-center">
                <MoneyCell
                  categoryId={cat.id}
                  budgeted={expected}
                  editable={!manageMode}
                  onSave={handleSaveBudget}
                />
              </div>
              <div className="hidden sm:block sm:col-span-2 text-center text-body-sm text-on-surface-variant">
                {editingDefaults ? '' : money(received)}
              </div>
              <div
                className={`col-span-3 sm:col-span-2 pr-2 text-right text-body-sm ${
                  Math.abs(extra) < 0.005 ? 'text-on-surface-variant' : extra > 0 ? 'font-medium text-status-success' : 'font-medium text-status-error'
                }`}
                title="Received − expected (extra to assign via Ready to Assign)"
              >
                {editingDefaults ? '' : Math.abs(extra) < 0.005 ? '' : `${extra < 0 ? '\u2212' : '+'}${money(Math.abs(extra))}`}
              </div>
            </div>
          )
        })}
      </div>
      )}

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragOver={manageMode ? handleDragOver : undefined}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragEnd}
      >
        <SortableContext items={flatIds} strategy={verticalListSortingStrategy}>
          <div className="flex flex-col">
            {flatRows.length === 0 && (
              <p className="py-space-md text-body-sm text-on-surface-variant">
                No categories yet. Use the pencil next to Category to add some.
              </p>
            )}
            {flatRows.map((row) => (
              <SortableCategoryRow key={row.id} {...rowProps(row)} />
            ))}
          </div>
        </SortableContext>

        <DragOverlay dropAnimation={null}>
          {activeRow ? (
            <div className="min-w-[min(100%,36rem)] cursor-grabbing">
              <CategoryRowContent
                {...rowProps(activeRow)}
                isOverlay
                dragHandleProps={{}}
              />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      <div className="mt-2 grid grid-cols-12 items-center border-t border-border-hairline pt-2 font-semibold text-on-surface">
        <div className="col-span-6 sm:col-span-6 text-body-md">Totals</div>
        <div className="col-span-3 sm:col-span-2 text-center text-body-md" data-testid="totals-assigned">
          {money(editingDefaults ? defaultExpenseTotal : totalBudgeted)}
        </div>
        <div className="hidden sm:block sm:col-span-2 text-center text-body-md text-on-surface-variant">
          {editingDefaults ? '' : money(totalActivity)}
        </div>
        <div
          className={`col-span-3 sm:col-span-2 text-right text-body-md ${
            totalAvailable < 0 ? 'text-status-error' : 'text-sage-accent'
          }`}
        >
          {editingDefaults ? '' : formatSignedDollars(totalAvailable)}
        </div>
      </div>

      {targetCategory && (
        <TargetModal
          category={targetCategory}
          target={getTargetFor(targetCategory.id)}
          onSave={(values) => setTarget(targetCategory.id, values)}
          onClear={() => clearTarget(targetCategory.id)}
          onClose={() => setTargetCategory(null)}
        />
      )}

      {moveModal && (
        <MoveMoneyModal
          categories={leafCategories}
          coverPreset={moveModal.toCategoryId ? moveModal : null}
          onMove={moveMoney}
          onCover={coverOverspending}
          onClose={() => setMoveModal(null)}
        />
      )}

      {activityCategory && (
        <ActivityDetailModal
          categoryName={activityCategory.name}
          monthLabel={formatMonthLabel(currentMonth)}
          lines={activityLines}
          onClose={() => setActivityCategory(null)}
        />
      )}
    </div>
  )
}
