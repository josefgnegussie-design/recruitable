// Värden i PostgREST-filter. supabase-js skriver en array som {a,b} utan
// citattecken, och då delar Postgres ett värde med komma i flera element:
// "Lager, logistik och transport" blir "Lager" och " logistik och transport",
// som inget bolag har. Citera därför alltid.

// Ett värde, citerat, för in.(...) och arraylitteraler.
export function pgVarde(v) {
  return `"${String(v).replace(/["\\]/g, "\\$&")}"`;
}

// En Postgres-arraylitteral, för cs (contains) och ov (overlaps).
export function pgArray(varden) {
  return `{${varden.map(pgVarde).join(",")}}`;
}
