import { createAdminClient } from "@/lib/supabase/admin";
import { arSokId } from "@/lib/sokId";

// Loggning av AI-sökfältet till ai_sokningar (supabase/migration_ai_sokningar.sql).
// ENDAST SERVERSIDAN: använder service role-nyckeln.
//
// Inget här får fälla sökningen. Saknas tabellen eller nyckeln, eller svarar
// databasen fel, blir det ingen rad och besökaren märker ingenting.

// Texten sparas för att se hur besökare uttrycker sig, inte vem de är. Det som
// kan peka ut en person byts mot en markering.
export function rensaText(text) {
  return String(text || "")
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[e-post]")
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, "[länk]")
    .replace(/\+?\d[\d\s-]{6,}\d/g, "[nummer]")
    .slice(0, 350);
}

function klient() {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) return null;
  return createAdminClient();
}

// Returnerar radens id, eller null om inget sparades.
export async function sparaSokning({ text, ai, filter, detaljer, tolkat, traffar }) {
  const db = klient();
  if (!db) return null;
  try {
    const { data, error } = await db
      .from("ai_sokningar")
      .insert({
        text: rensaText(text),
        ai: Boolean(ai),
        omrade: filter.omrade || null,
        tjanst: filter.tjanst || null,
        ort: filter.ort || null,
        radie: filter.radie || null,
        antal: detaljer?.antal || null,
        start: detaljer?.start || null,
        tolkat: tolkat || {},
        traffar: Number.isInteger(traffar) ? traffar : null,
      })
      .select("id")
      .single();
    if (error) throw error;
    return data?.id ?? null;
  } catch (err) {
    console.warn("AI-sök: kunde inte logga sökningen:", err?.message);
    return null;
  }
}

const HANDELSER = {
  andrad: () => ({ andrad: true }),
  skickad: () => ({ forfragan_skickad: true }),
  betyg: (v) => (v === 1 || v === -1 ? { betyg: v } : null),
};

export async function registreraHandelse(id, typ, varde) {
  const andring = HANDELSER[typ]?.(varde);
  if (!arSokId(id) || !andring) return false;
  const db = klient();
  if (!db) return false;
  try {
    const { error } = await db.from("ai_sokningar").update(andring).eq("id", id);
    if (error) throw error;
    return true;
  } catch (err) {
    console.warn("AI-sök: kunde inte registrera händelsen:", err?.message);
    return false;
  }
}
