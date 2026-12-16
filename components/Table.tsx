import type { ReactNode } from "react";

export interface Column { label: string; right?: boolean; wide?: boolean }

/** A real table on a wide screen; on a phone each row becomes a labelled block, so nothing scrolls sideways. */
export function Table({ label, columns, rows }: { label: string; columns: Column[]; rows: { key: string | number; cells: ReactNode[] }[] }) {
  return (
    <table role="table" aria-label={label} className="block w-full text-[13px] md:table">
      <thead role="rowgroup" className="sr-only md:not-sr-only md:table-header-group">
        <tr role="row" className="md:border-b md:border-line">
          {columns.map((c) => <th key={c.label} role="columnheader" scope="col" className={`bg-raised px-3 py-2 text-xs font-medium text-muted first:rounded-l-md last:rounded-r-md ${c.right ? "text-right" : "text-left"}`}>{c.label}</th>)}
        </tr>
      </thead>
      <tbody role="rowgroup" className="block md:table-row-group">
        {rows.map((r) => (
          <tr key={r.key} role="row" className="block border-b border-line py-3 transition-colors last:border-0 md:table-row md:py-0 md:hover:bg-raised">
            {r.cells.map((cell, i) => (
              <td key={columns[i]!.label} role="cell" className={`flex gap-3 py-0.5 align-top md:table-cell md:px-3 md:py-2.5 ${columns[i]!.right ? "md:text-right" : ""} ${columns[i]!.wide ? "" : "md:whitespace-nowrap"}`}>
                <span aria-hidden className="w-24 shrink-0 text-muted md:hidden">{columns[i]!.label}</span>
                <span className="min-w-0 break-words">{cell}</span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
