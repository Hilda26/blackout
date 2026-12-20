// Looks up real figures on the web through Monid (Tavily web search), server side only.
export type Found = { answer: string; sources: { title: string; url: string }[]; facts: string };

const day = 24 * 60 * 60 * 1000;
const cache = new Map<string, { at: number; found: Found | null }>();
let spent = { since: Date.now(), calls: 0 };
const DAILY_CAP = 150;

export const lookupEnabled = () => Boolean(process.env.MONID_API_KEY);

export async function lookUp(ask: string, signal?: AbortSignal): Promise<Found | null> {
  const key = process.env.MONID_API_KEY;
  if (!key) return null;
  const name = ask.trim().toLowerCase();
  const hit = cache.get(name);
  if (hit && Date.now() - hit.at < day) return hit.found;
  if (Date.now() - spent.since > day) spent = { since: Date.now(), calls: 0 };
  if (spent.calls >= DAILY_CAP) return null;
  spent.calls++;
  try {
    const response = await fetch("https://api.monid.ai/v1/run", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "tavily",
        endpoint: "/search",
        input: { body: { query: `${ask} specifications typical figures`, max_results: 4, include_answer: true, search_depth: "basic" } },
        maxCost: 0.02,
      }),
      signal: AbortSignal.any([AbortSignal.timeout(9000), ...(signal ? [signal] : [])]),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.status !== "COMPLETED") {
      console.error("Monid lookup failed", response.status, result?.status, result?.errorCode);
      return null;
    }
    const out = result.output ?? {};
    const rows: { title?: string; url?: string; content?: string }[] = Array.isArray(out.results) ? out.results : [];
    const sources = rows.filter((r) => r.url && /^https?:\/\//.test(r.url)).slice(0, 3).map((r) => ({ title: String(r.title ?? r.url).slice(0, 90), url: String(r.url) }));
    const answer = typeof out.answer === "string" ? out.answer.slice(0, 500) : "";
    if (!answer && !rows.length) return null;
    const facts = [answer && `Summary: ${answer}`, ...rows.slice(0, 3).map((r) => `From ${r.title ?? r.url}: ${String(r.content ?? "").replace(/\s+/g, " ").slice(0, 500)}`)].filter(Boolean).join("\n");
    const found = { answer, sources, facts };
    cache.set(name, { at: Date.now(), found });
    return found;
  } catch (e) {
    console.error("Monid lookup error", (e as Error).name);
    return null;
  }
}
