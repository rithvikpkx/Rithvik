"use client";

/** A plain table of strings (numbers right-aligned when a column is numeric). */
export function Table({ columns, rows }: { columns: string[]; rows: string[][] }) {
  const numeric = columns.map((_, j) => rows.length > 0 && rows.every((r) => /^[-+$]?[\d.,]+[%kMx]?$/.test((r[j] ?? "").trim())));
  return (
    <div className="ch ch-scroll">
      <table className="ch-table">
        <thead><tr>{columns.map((c, i) => <th key={i} scope="col" className={numeric[i] ? "num" : undefined}>{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{columns.map((_, j) => <td key={j} className={numeric[j] ? "num" : undefined}>{r[j] ?? ""}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** A row of headline numbers: label, value, optional note. A figure, not a chart, so no plot and no hover. */
export function StatRow({ items }: { items: { label: string; value: string; note?: string }[] }) {
  return (
    <ul className="ch ch-stats">
      {items.map((s, i) => (
        <li key={i} className="ch-stat"><span className="l">{s.label}</span><span className="v">{s.value}</span>{s.note && <span className="n">{s.note}</span>}</li>
      ))}
    </ul>
  );
}

export type Check = { t: number | string; ok: boolean; ms: number | null };

