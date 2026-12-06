// Id:t för en loggad AI-sökning (ai_sokningar.id). Egen fil utan serverberoenden,
// så att både sidan och klientkomponenterna kan kontrollera formen.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function arSokId(v) {
  return typeof v === "string" && UUID_RE.test(v);
}

// Skickar en händelse om sökningen. Tyst: mätningen får aldrig störa besökaren.
export function skickaSokHandelse(sokId, typ, varde) {
  if (!arSokId(sokId)) return;
  try {
    const kropp = JSON.stringify({ sokId, typ, varde });
    if (typ === "andrad" && navigator.sendBeacon) {
      navigator.sendBeacon("/api/ai-sok/handelse", new Blob([kropp], { type: "application/json" }));
      return;
    }
    fetch("/api/ai-sok/handelse", { method: "POST", headers: { "Content-Type": "application/json" }, body: kropp, keepalive: true }).catch(() => {});
  } catch {
    // Ingenting att göra.
  }
}
