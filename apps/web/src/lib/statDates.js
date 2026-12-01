/** Shared date helpers for the stat cards. Dates are local YYYY-MM-DD strings. */

export function dayKeyOf(date) {
  if (date instanceof Date) {
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')
    return `${date.getFullYear()}-${m}-${d}`
  }
  return String(date || '').slice(0, 10)
}

export function daysBetween(fromKey, toKey) {
  return Math.round((new Date(`${toKey}T12:00:00`) - new Date(`${fromKey}T12:00:00`)) / 86400000)
}

export function addDaysKey(key, n) {
  const d = new Date(`${key}T12:00:00`)
  d.setDate(d.getDate() + n)
  return dayKeyOf(d)
}

export function monthOfKey(key) {
  return String(key).slice(0, 7)
}
