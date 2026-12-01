/** Small bar chart for a run of months: values only, the latest bar darker. */
export default function MiniBars({ points, value = (p) => p.value, label = (p) => p.month, height = 40, testid }) {
  const values = points.map(value)
  const max = Math.max(1, ...values)
  return (
    <div className="flex items-end gap-1" style={{ height }} data-testid={testid} aria-hidden="true">
      {points.map((p, i) => (
        <div
          key={label(p)}
          title={`${label(p)}: ${values[i]}`}
          className={`flex-1 rounded-sm ${i === points.length - 1 ? 'bg-primary' : 'bg-primary/30'}`}
          style={{ height: `${Math.max(values[i] > 0 ? 6 : 2, (values[i] / max) * 100)}%` }}
        />
      ))}
    </div>
  )
}
