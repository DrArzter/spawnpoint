// A console primitive. Its contract is in web/DESIGN.md "Primitives".

import { useRef, type ReactNode } from "react";

import { Icon, type IconName } from "../../../icons";
import { cx } from "../../../lib/cx";
import { RowProgress, type RowWork } from "./RowProgress";
import { ARRIVED, RESTED, useArrivals } from "./Tick";
import { Skeleton } from "./Skeleton";
import { EmptyLoading } from "./Empty";
import { rememberedRows, useColumnWidths, useFilledColumns, useSkeletonRows } from "./rows";
import { t } from "../../../i18n";

/**
 * A column's role decides its layout:
 * - `lead`: the row's identity, cut on one line with the whole of it in the tooltip; on a phone it spans the record
 *   and its link covers the row;
 * - `num`: right-aligned;
 * - `act`: the one end-edge action column (one button style), sticky when the table scrolls;
 * - `wide`: drops when the table is under 960px wide;
 * - `optional`: drops when the table is under 1040px wide, and under a 1440px window beside a split panel (`split`);
 * - `check`: a selection checkbox.
 */
export type ColumnKind = "lead" | "num" | "act" | "wide" | "optional" | "check";
export type SortDirection = "ascending" | "descending";

export type Column<Row> = Readonly<{
  id: string;
  /** The header text; also the record label on a phone. `act` columns name themselves "Actions" for assistive technology. */
  header: string;
  render: (row: Row) => ReactNode;
  kind?: ColumnKind;
  /** The column is sorted this way now; with `onSort`, its header is a button. */
  sort?: SortDirection | null;
  onSort?: () => void;
  /** A width class the page owns, for a column that must not squeeze. */
  className?: string;
  /** A long value: the column takes the width the others leave, and the value is cut with an ellipsis only when that runs out. */
  clip?: boolean;
  /** Header content when it is not text, such as a select-all checkbox. */
  headerCell?: ReactNode;
  /** The cell says nothing for this row; a column blank in every row is not drawn. */
  blank?: (row: Row) => boolean;
  /** The cell's placeholder while the table loads, at the loaded cell's size, where a text line would not keep it (a person, a picker). */
  placeholder?: ReactNode;
}>;

export type TableVariant = "default" | "fixed" | "matrix";

/**
 * One native table for one list: labels once in the header, every row on
 * the same column tracks, one action column at the end edge. At 760px of its
 * own width and up it stays a table and drops columns by kind; under it each
 * row becomes a record whose cells carry their header as a label. `matrix`
 * stays a table.
 */
export function Table<Row>({ label, columns: all, rows, rowKey, selected, empty, loading = false, variant = "default", split = false, arrivals = false, progress, rested, className }: Readonly<{
  label: string;
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  selected?: (row: Row) => boolean;
  /** Drawn in one row across the table when there are no rows. */
  empty?: ReactNode;
  loading?: boolean;
  variant?: TableVariant;
  /** The table shares its width with a split panel. */
  split?: boolean;
  /**
   * Rows that arrived while the view is open (A9). `true` works them out from
   * the rows shown, for a table that shows every row; a paged or filtered table
   * passes the set from `useArrivals` over all of the model's rows, so a page
   * turn or a cleared filter marks nothing.
   */
  arrivals?: boolean | ReadonlySet<string>;
  /** The operation that holds a row, drawn as a rule along the row's bottom edge (A28); null for a row at rest. */
  progress?: (row: Row) => RowWork | null;
  /** The rows whose work has just ended, from `useRested` (A29). */
  rested?: ReadonlySet<string>;
  className?: string;
}>) {
  const tracked = useArrivals(arrivals === true ? rows.map(rowKey) : []);
  const fresh = typeof arrivals === "object" ? arrivals : tracked;
  const placeholders = useSkeletonRows(label, rows.length, loading);
  const columns = useFilledColumns(label, all, rows, loading);
  // A list that was empty the last time loads as its empty state, not as a row the content will not have.
  const wasEmpty = loading && rows.length === 0 && empty !== undefined && rememberedRows(label) === 0;
  const table = useRef<HTMLTableElement>(null);
  useColumnWidths(label, loading, table, rows.length);
  return (
    <div className={cx("c-table-wrap", split && "c-table-split", className)}>
      <table aria-label={label} className={cx("c-table", variant !== "default" && `c-table-${variant}`)} data-layout="rows" ref={table}>
        <thead>
          <tr>
            {columns.map((column, index) => (
              <th aria-sort={column.sort ?? undefined} className={cx(column.kind && `c-col-${column.kind}`, column.clip && "c-col-clip", column.className)} data-col={column.kind === "act" ? "actions" : undefined} data-rail={index === 0 ? "" : undefined} key={column.id} scope="col">
                {column.headerCell ?? <HeaderLabel column={column} />}
              </th>
            ))}
          </tr>
        </thead>
        {loading ? !wasEmpty && <LoadingBody columns={columns} count={placeholders} /> : (
          <tbody>
            {rows.map((row) => {
              const work = progress?.(row) ?? null;
              return (
                <tr className={cx(selected?.(row) && "c-row-selected", fresh.has(rowKey(row)) && ARRIVED, rested?.has(rowKey(row)) && RESTED) || undefined} key={rowKey(row)}>
                  {columns.map((column, index) => (
                    <td className={cx(column.kind && `c-col-${column.kind}`, column.clip && "c-col-clip", column.className)} data-col={column.kind === "act" ? "actions" : undefined} data-cut={column.kind === "lead" ? "" : undefined} data-rail={index === 0 ? "" : undefined} data-label={column.kind === "act" || column.kind === "lead" || column.kind === "check" ? undefined : column.header} key={column.id}>
                      {column.render(row)}
                      {/* The rule stands on the row, not the cell: the row is its containing block. */}
                      {index === 0 && work && <RowProgress work={work} />}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        )}
      </table>
      {/* Under its header, an empty table's state takes the rest of the card, so it sits in the free area's centre. */}
      {!loading && rows.length === 0 && empty !== undefined && <div className="c-table-empty">{empty}</div>}
      {wasEmpty && <div className="c-table-empty"><EmptyLoading empty={empty} label={t("common.loading")} /></div>}
    </div>
  );
}

/**
 * A cell's placeholder: the size of what the column holds, so the row keeps its
 * height. The action column holds one block as wide as its actions were the
 * last time at this width (--c-act-w, from useColumnWidths), else as wide as
 * two small controls.
 */
function placeholder(kind: ColumnKind | undefined) {
  if (kind === "act") return <Skeleton height="var(--c-ctl-sm)" width="var(--c-act-w, calc(2 * var(--c-ctl-sm)))" />;
  if (kind === "check") return <Skeleton height={18} width={18} />;
  const width = { lead: "60%", num: "3em" } as Readonly<Partial<Record<ColumnKind, string>>>;
  return <Skeleton text width={(kind && width[kind]) ?? "50%"} />;
}

/** The rows of a table that is loading: the same cells, classes and labels as a loaded row. */
function LoadingBody<Row>({ columns, count }: Readonly<{ columns: readonly Column<Row>[]; count: number }>) {
  return (
    <tbody aria-busy="true" aria-label={t("common.loading")}>
      {Array.from({ length: count }, (_, row) => (
        <tr key={row}>
          {columns.map((column, index) => (
            <td className={cx(column.kind && `c-col-${column.kind}`, column.clip && "c-col-clip", column.className)} data-col={column.kind === "act" ? "actions" : undefined} data-label={column.kind === "act" || column.kind === "lead" || column.kind === "check" ? undefined : column.header} data-rail={index === 0 ? "" : undefined} key={column.id}>
              {column.placeholder ?? placeholder(column.kind)}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}

function sortIcon(sort: SortDirection | null | undefined): IconName {
  if (sort === "descending") return "arrow_downward";
  return sort === "ascending" ? "arrow_upward" : "unfold_more";
}

function HeaderLabel<Row>({ column }: Readonly<{ column: Column<Row> }>) {
  if (column.kind === "act") return <span className="c-sr">{column.header}</span>;
  if (!column.onSort) return <>{column.header}</>;
  return (
    <button className="c-sort" onClick={column.onSort} type="button">
      <span>{column.header}</span>
      <Icon name={sortIcon(column.sort)} size={16} />
    </button>
  );
}

/** The next sort state when a header is pressed: ascending first, then descending. */
export function nextSort(current: SortDirection | null | undefined): SortDirection {
  return current === "ascending" ? "descending" : "ascending";
}
