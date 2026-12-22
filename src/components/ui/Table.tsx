import type { ReactNode } from 'react'

export type Column<T> = {
  key: string
  header: ReactNode
  className?: string
  cell: (row: T) => ReactNode
  /** Shown on mobile card layout; defaults to header text when string */
  mobileLabel?: string
  /** Hide this column from mobile cards */
  hideOnMobile?: boolean
  /** Default true; set false for interactive cells (toggle, menu, …) */
  truncate?: boolean
}

type TableProps<T> = {
  columns: Column<T>[]
  rows: T[]
  getRowKey: (row: T) => string
  onRowClick?: (row: T) => void
  rowClassName?: (row: T) => string
  /** Custom mobile card renderer; if omitted, auto-builds from columns */
  renderMobileCard?: (row: T) => ReactNode
}

function labelOf(column: Column<unknown>): string | null {
  if (column.mobileLabel) return column.mobileLabel
  if (typeof column.header === 'string') return column.header
  return null
}

export function Table<T>({
  columns,
  rows,
  getRowKey,
  onRowClick,
  rowClassName,
  renderMobileCard,
}: TableProps<T>) {
  const mobileColumns = columns.filter((column) => !column.hideOnMobile)

  return (
    <>
      {/* Mobile cards */}
      <ul className="flex flex-col gap-3 md:hidden">
        {rows.map((row) => (
          <li key={getRowKey(row)}>
            {renderMobileCard ? (
              renderMobileCard(row)
            ) : (
              <button
                type="button"
                className={`card-surface flex w-full flex-col gap-2 p-4 text-left transition duration-150 active:scale-[0.99] ${
                  onRowClick ? '' : 'cursor-default'
                } ${rowClassName?.(row) ?? ''}`}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                disabled={!onRowClick}
              >
                {mobileColumns.map((column) => {
                  const label = labelOf(column as Column<unknown>)
                  return (
                    <div key={column.key} className="min-w-0">
                      {label ? <p className="text-xs font-medium text-muted">{label}</p> : null}
                      <div className="text-[15px] text-ink">{column.cell(row)}</div>
                    </div>
                  )
                })}
              </button>
            )}
          </li>
        ))}
      </ul>

      {/* Desktop table — larghezza contenuta, niente scroll orizzontale */}
      <div className="card-surface hidden min-w-0 overflow-hidden md:block">
        <table className="w-full table-fixed border-collapse text-left text-sm">
          <thead className="bg-canvas text-[11px] font-medium uppercase tracking-wide text-muted">
            <tr>
              {columns.map((column) => (
                <th key={column.key} scope="col" className={`px-2 py-2.5 ${column.className ?? ''}`}>
                  <div className="truncate">{column.header}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => (
              <tr
                key={getRowKey(row)}
                className={`align-middle transition-colors duration-150 hover:bg-canvas/80 ${onRowClick ? 'cursor-pointer' : ''} ${rowClassName?.(row) ?? ''}`}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
              >
                {columns.map((column) => (
                  <td key={column.key} className={`px-2 py-2.5 text-ink ${column.className ?? ''}`}>
                    <div className={`min-w-0 ${column.truncate !== false ? 'truncate' : ''}`}>
                      {column.cell(row)}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
