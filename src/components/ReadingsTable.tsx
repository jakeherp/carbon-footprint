import {
  columnFilteringFeature,
  createColumnHelper,
  createFilteredRowModel,
  createSortedRowModel,
  functionalUpdate,
  rowSortingFeature,
  sortFn_basic,
  tableFeatures,
  useTable,
  type ColumnFiltersState,
  type SortingState,
  type Updater,
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useEffect, useRef } from 'react'
import { fmtNum } from '../lib/format'
import { TIME_OF_DAY, type Reading, type TimeOfDay } from '../lib/readings'

// Table v9: register only the features this table uses. Module scope keeps them stable across renders.
const features = tableFeatures({
  columnFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { basic: sortFn_basic },
})

const helper = createColumnHelper<typeof features, Reading>()

const intervalFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** A number, or a dash that screen readers announce as "not available" (no reading, or no factor). */
function Value({ value, digits }: { value: number | undefined; digits: number }) {
  if (value === undefined)
    return (
      <>
        <span aria-hidden>–</span>
        <span className="sr-only">not available</span>
      </>
    )
  return <>{fmtNum(value, digits)}</>
}

const numeric = (id: keyof Reading, header: string, digits: number) =>
  helper.accessor((r) => (r[id] as number | null) ?? undefined, {
    id,
    header,
    cell: (info) => <Value value={info.getValue()} digits={digits} />,
    sortFn: 'basic',
    sortUndefined: 'last', // missing readings sink to the bottom in either direction
    sortDescFirst: true, // the first click on a quantity shows the largest values
  })

const columns = helper.columns([
  helper.accessor('start', {
    header: 'Half-hour starting',
    cell: (info) => intervalFormat.format(info.getValue()),
    sortFn: 'basic',
    // The time-of-day filter works on UK clock time, precomputed per reading
    filterFn: (row, _id, value: TimeOfDay) => TIME_OF_DAY[value].test(row.original.minuteOfDay),
  }),
  numeric('electricityKwh', 'Electricity (kWh)', 3),
  numeric('gasKwh', 'Gas (kWh)', 3),
  numeric('electricityG', 'Electricity CO₂e (g)', 0),
  numeric('gasG', 'Gas CO₂e (g)', 0),
  numeric('totalG', 'Total CO₂e (g)', 0),
])

const ROW_HEIGHT = 36

interface Props {
  data: Reading[]
  sorting: SortingState
  onSortingChange: (sorting: SortingState) => void
  timeOfDay: TimeOfDay
}

/**
 * Every half-hourly reading in one sortable, filterable table. TanStack Table sorts and filters all
 * rows (tens of thousands); TanStack Virtual renders only the rows in view, plus a few either side.
 */
export function ReadingsTable({ data, sorting, onSortingChange, timeOfDay }: Props) {
  // Sorting and the filter live in the URL (see routes/readings.tsx), so the table is controlled
  const columnFilters: ColumnFiltersState = timeOfDay === 'all' ? [] : [{ id: 'start', value: timeOfDay }]
  const table = useTable({
    features,
    columns,
    data,
    getRowId: (r) => String(r.start),
    state: { sorting, columnFilters },
    onSortingChange: (updater: Updater<SortingState>) => onSortingChange(functionalUpdate(updater, sorting)),
    enableSortingRemoval: false,
  })
  const rows = table.getRowModel().rows

  const scrollRef = useRef<HTMLDivElement>(null)
  // oxlint-disable-next-line react/incompatible-library -- this app doesn't use the React Compiler
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    getItemKey: (i) => rows[i].id,
    overscan: 12,
  })
  // A new order or filter starts at the top, rather than somewhere in the middle of different rows
  const viewKey = `${sorting[0]?.id}.${sorting[0]?.desc}.${timeOfDay}`
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
  }, [viewKey])

  const items = virtualizer.getVirtualItems()
  // Spacer rows above and below the rendered window keep native table layout and semantics intact
  const padTop = items[0]?.start ?? 0
  const padBottom = virtualizer.getTotalSize() - (items.at(-1)?.end ?? 0)
  const colCount = columns.length

  const sortedBy = sorting[0] && table.getColumn(sorting[0].id)?.columnDef.header
  const order = sorting[0]?.id === 'start' ? (sorting[0].desc ? 'newest first' : 'oldest first') : sorting[0]?.desc ? 'highest first' : 'lowest first'

  return (
    <>
      <p className="muted" role="status">
        Showing {fmtNum(rows.length)} of {fmtNum(data.length)} half-hours
        {typeof sortedBy === 'string' && <>, sorted by {sortedBy}, {order}</>}.
      </p>
      <div ref={scrollRef} className="virtual-scroll" role="region" aria-label="Half-hourly readings table" tabIndex={0}>
        {/* aria-rowcount/rowindex tell screen readers how big the table is, although only some rows exist */}
        <table className="readings" aria-rowcount={rows.length + 1}>
          <caption className="sr-only">
            Half-hourly readings. Only the rows in view are rendered; scroll the table to move through them.
          </caption>
          <colgroup>
            <col className="col-interval" />
            {Array.from({ length: colCount - 1 }, (_, i) => <col key={i} />)}
          </colgroup>
          <thead>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id} aria-rowindex={1}>
                {group.headers.map((header) => {
                  const dir = header.column.getIsSorted()
                  const numericCol = header.column.id !== 'start'
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      className={numericCol ? 'num' : undefined}
                      aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}
                    >
                      <button type="button" className="sort" onClick={header.column.getToggleSortingHandler()}>
                        <table.FlexRender header={header} />
                        <span aria-hidden className="sort-icon">{dir === 'asc' ? '▲' : dir === 'desc' ? '▼' : '↕'}</span>
                      </button>
                    </th>
                  )
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {padTop > 0 && (
              <tr aria-hidden className="spacer">
                <td colSpan={colCount} style={{ height: padTop }} />
              </tr>
            )}
            {items.map((item) => {
              const row = rows[item.index]
              const [first, ...rest] = row.getAllCells()
              return (
                <tr key={row.id} aria-rowindex={item.index + 2} style={{ height: ROW_HEIGHT }}>
                  <th scope="row">
                    <table.FlexRender cell={first} />
                  </th>
                  {rest.map((cell) => (
                    <td key={cell.id} className="num">
                      <table.FlexRender cell={cell} />
                    </td>
                  ))}
                </tr>
              )
            })}
            {padBottom > 0 && (
              <tr aria-hidden className="spacer">
                <td colSpan={colCount} style={{ height: padBottom }} />
              </tr>
            )}
          </tbody>
        </table>
        {rows.length === 0 && <p className="muted empty">No readings match this filter.</p>}
      </div>
    </>
  )
}
