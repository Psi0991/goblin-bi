import { useState, type DragEvent } from 'react'
import { ArrowDown, ChevronDown, ChevronUp, GripVertical } from 'lucide-react'
import { Check } from './Controls'
import { saleCurveDescription } from '../components/SalePrices'
import type { Column } from './recipeColumns'

type ColumnOrder = {
  order: Column[]
  label: (key: Column) => string
  onMove: (source: Column, target: Column) => void
}

function useColumnDrag(order: Column[], onMove: ColumnOrder['onMove']) {
  const [source, setSource] = useState<Column | null>(null)
  const [target, setTarget] = useState<Column | null>(null)
  const finish = () => {
    setSource(null)
    setTarget(null)
  }
  return (key: Column) => ({
    draggable: order.length > 1,
    'data-dragging': key === source || undefined,
    'data-drop': source && key === target && source !== key
      ? order.indexOf(source) < order.indexOf(key) ? 'after' : 'before'
      : undefined,
    onDragStart(event: DragEvent) {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('application/x-goblin-bi-column', key)
      setSource(key)
    },
    onDragOver(event: DragEvent) {
      if (!source) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      setTarget(key)
    },
    onDragLeave(event: DragEvent) {
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
      setTarget((old) => old === key ? null : old)
    },
    onDrop(event: DragEvent) {
      if (!source) return
      event.preventDefault()
      if (source !== key) onMove(source, key)
      finish()
    },
    onDragEnd: finish,
  })
}

export function RecipeColumnHeaders({ order, label, onMove, sort, descending, onSort }: ColumnOrder & {
  sort: Column
  descending: boolean
  onSort: (key: Column) => void
}) {
  const drag = useColumnDrag(order, onMove)
  return (
    <thead>
      <tr>
        <th>Recipe</th>
        {order.map((key) => (
          <th key={key} data-column={key} {...drag(key)}
            aria-sort={sort === key ? (descending ? 'descending' : 'ascending') : undefined}>
            <button title={(key === 'sale' ? saleCurveDescription + ' ' : '') + 'Click to sort. Drag to reorder.'} onClick={() => onSort(key)}>
              {label(key)}
              {sort === key && <ArrowDown size={11} style={{ transform: descending ? '' : 'rotate(180deg)' }} />}
            </button>
          </th>
        ))}
      </tr>
    </thead>
  )
}

export function ColumnPicker({ order, options, label, onMove, onToggle }: ColumnOrder & {
  options: Column[]
  onToggle: (key: Column, checked: boolean) => void
}) {
  const drag = useColumnDrag(order, onMove)
  const available = options.filter((key) => !order.includes(key))
  return (
    <>
      <div>
        <h3>Selected columns</h3>
        <p className="hint">Drag a row or use the arrows to change the column order.</p>
        <ol className="column-order" aria-label="Selected columns">
          {order.map((key, index) => (
            <li key={key} {...drag(key)}>
              <GripVertical size={16} className="column-grip" aria-hidden="true" />
              <label className="check">
                <input type="checkbox" checked disabled={order.length === 1} onChange={() => onToggle(key, false)} />
                {label(key)}
              </label>
              <button type="button" disabled={index === 0} aria-label={'Move ' + label(key) + ' up'}
                onClick={() => onMove(key, order[index - 1])}><ChevronUp size={15} /></button>
              <button type="button" disabled={index === order.length - 1} aria-label={'Move ' + label(key) + ' down'}
                onClick={() => onMove(key, order[index + 1])}><ChevronDown size={15} /></button>
            </li>
          ))}
        </ol>
      </div>
      {available.length > 0 && <div>
        <h3>Available columns</h3>
        <div className="field-grid available-columns">
          {available.map((key) => (
            <Check key={key} checked={false} onChange={() => onToggle(key, true)}>{label(key)}</Check>
          ))}
        </div>
      </div>}
    </>
  )
}
