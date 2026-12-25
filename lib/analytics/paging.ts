/** PostgREST caps one response at 1000 rows (Supabase's default max-rows), so a `.limit(5000)` silently stops at
 *  1000. Reads in pages of this size instead. */
export const PAGE_ROWS = 1000;

type Page<T> = PromiseLike<{ data: T[] | null; error: unknown }>;

/** Up to `max` rows of a query, read page by page with `page(from, to)` (an inclusive `.range()`), in the query's own
 *  order. Sort the query newest first so that a read cut at `max` drops the oldest rows, never the newest; reverse
 *  the result where oldest first is wanted. Throws the first error. */
export async function readPaged<T>(page: (from: number, to: number) => Page<T>, max: number): Promise<T[]> {
  const out: T[] = [];
  while (out.length < max) {
    const n = Math.min(PAGE_ROWS, max - out.length);
    const { data, error } = await page(out.length, out.length + n - 1);
    if (error) throw error;
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < n) break; // a short page is the last one
  }
  return out;
}
