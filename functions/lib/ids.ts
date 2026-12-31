/** The [id] in a route, or null if it isn't a positive whole number. */
export function parseId(params: Record<string, string | string[]>): number | null {
  const id = Number(Array.isArray(params.id) ? params.id[0] : params.id);
  return Number.isInteger(id) && id > 0 ? id : null;
}
