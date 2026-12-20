"use client";

import { Renderer } from "@openuidev/react-lang";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { compile, evaluate, extract, format, typicalError } from "@/lib/compile";
import { examples } from "@/lib/examples";
import { library } from "@/lib/library";
import { Paper, type Ruler } from "@/lib/paper";

type Extracted = ReturnType<typeof extract>;
const round = (n: number) => new Intl.NumberFormat("en", { maximumSignificantDigits: 3 }).format(n);

export default function Page() {
  const [ask, setAsk] = useState(examples[0].ask);
  const [code, setCode] = useState(examples[0].code);
  const [source, setSource] = useState<"saved" | "live">("saved");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const [canLookup, setCanLookup] = useState(false);
  const [lookup, setLookup] = useState(true);
  const [found, setFound] = useState<{ answer: string; sources: { title: string; url: string }[] } | null>(null);
  const [tool, setTool] = useState<Extracted | null>(null);
  const [rulers, setRulers] = useState<Ruler[]>([]);
  const [power, setPower] = useState(true);
  const [numbers, setNumbers] = useState<Record<string, number>>({});
  const [reading, setReading] = useState("");
  const [result, setResult] = useState<{ read: number; truth: number } | null>(null);
  const room = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const run = useRef(0);
  const abort = useRef<AbortController | null>(null);

  const compiled = useMemo(() => (tool?.answer ? compile(tool.answer.ast, tool.dials, tool.answer) : null), [tool]);
  const error95 = useMemo(() => (compiled?.ok && tool?.answer ? typicalError(compiled.sheet, tool.answer.ast, tool.dials) : 0), [compiled, tool]);

  useEffect(() => {
    fetch("/api/generate").then((r) => r.json()).then((j) => setCanLookup(Boolean(j.lookup))).catch(() => {});
  }, []);

  const begin = () => {
    setFound(null);
    abort.current?.abort();
    setCode("");
    setTool(null);
    setRulers([]);
    setResult(null);
    setError("");
    setStreaming(true);
    return ++run.current;
  };

  const playSaved = (example: (typeof examples)[number]) => {
    const id = begin();
    setAsk(example.ask);
    setSource("saved");
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let n = still ? example.code.length : 0;
    const tick = () => {
      if (run.current !== id) return;
      n += 5;
      setCode(example.code.slice(0, n));
      if (n < example.code.length) setTimeout(tick, 22);
      else setStreaming(false);
    };
    tick();
  };

  const generate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ask.trim() || streaming) return;
    const id = begin();
    setSource("live");
    abort.current = new AbortController();
    try {
      const response = await fetch("/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ask, lookup: canLookup && lookup }), signal: abort.current.signal });
      if (!response.ok) throw new Error((await response.json()).error);
      const header = response.headers.get("X-Lookup");
      if (header) try { setFound(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(header), (c) => c.charCodeAt(0))))); } catch {}
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
      let text = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done || run.current !== id) break;
        text += value;
        setCode(text);
      }
      if (run.current === id && !text.trim()) throw new Error("The AI sent back an empty answer. Try again.");
    } catch (e) {
      if (run.current === id && (e as Error).name !== "AbortError") setError(e instanceof TypeError ? "The AI service stopped answering. Try again in a moment, or use a saved example." : (e as Error).message);
    } finally {
      if (run.current === id) setStreaming(false);
    }
  };

  const onParse = useCallback((parsed: any) => {
    if (!parsed?.root) return;
    const next = extract(parsed.root);
    setTool((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
  }, []);

  const shuffle = () => {
    if (!compiled?.ok) return;
    const next: Record<string, number> = {};
    for (const panel of compiled.sheet.panels)
      for (const s of [panel.left, panel.right]) {
        if (!s.dial) continue;
        // Counts such as people should stay whole when the dial moves in whole steps.
        const step = tool?.dials.find((d) => d.name === s.dial)?.step;
        const whole = step && step >= 1 ? s.ticks.filter((t) => Number.isInteger(t.value)) : [];
        const marks = whole.length ? whole : s.ticks;
        next[s.dial] = marks[Math.floor(Math.random() * marks.length)].value;
      }
    setNumbers(next);
    setReading("");
    setResult(null);
  };

  const aim = (x: number, y: number) => {
    room.current?.style.setProperty("--x", `${x}px`);
    room.current?.style.setProperty("--y", `${y}px`);
  };

  const cutPower = () => {
    const box = sheet.current!.getBoundingClientRect();
    aim(box.left + box.width / 2, Math.min(box.top + box.height / 2, innerHeight * 0.6));
    shuffle();
    setRulers([]);
    setPower(false);
  };

  const restore = () => {
    const read = Number(reading);
    if (reading.trim() && Number.isFinite(read) && tool?.answer) setResult({ read, truth: evaluate(tool.answer.ast, numbers) });
    setPower(true);
  };

  const ready = compiled?.ok && !streaming;
  const off = result && result.truth ? Math.abs(result.read / result.truth - 1) * 100 : 0;

  return (
    <main ref={room} className={power ? "" : "dark"} onPointerMove={power ? undefined : (e) => aim(e.clientX, e.clientY)}>
      <div className="side">
        <header>
          <h1>Blackout</h1>
          <button className="mains" disabled={!ready} onClick={power ? cutPower : restore}>
            {power ? "Cut the power" : "Restore power"}
            <span className="rocker" aria-hidden="true" />
          </button>
        </header>

        {power ? (
          <>
            <form className="ask" onSubmit={generate}>
              <label htmlFor="ask">Ask for a calculator. Keep using it when the power goes out.</label>
              <div>
                <textarea
                  id="ask"
                  spellCheck={false}
                  rows={1}
                  value={ask}
                  maxLength={400}
                  placeholder="What do you need to work out?"
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setAsk(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                    e.preventDefault();
                    e.currentTarget.form!.requestSubmit();
                  }}
                />
                <button disabled={streaming || !ask.trim()}>{streaming ? "Making it…" : "Make it"}</button>
              </div>
              <p className="saved">
                Or try
                {examples.map((e) => (
                  <button type="button" key={e.id} aria-label={e.ask} aria-pressed={source === "saved" && ask === e.ask} onClick={() => playSaved(e)}>
                    {e.short}
                  </button>
                ))}
              </p>
              {canLookup && (
                <label className="lookup">
                  <input type="checkbox" checked={lookup} onChange={(e) => setLookup(e.target.checked)} /> Look up real numbers on the web first (Monid)
                </label>
              )}
              {error && <p className="error" role="alert">{error}</p>}
            </form>

            {found && (
              <section className="found" aria-label="Found on the web">
                <h2>Found on the web</h2>
                {found.answer && <p>{found.answer}</p>}
                <p className="from">
                  Sources:{" "}
                  {found.sources.map((s) => (
                    <a key={s.url} href={s.url} target="_blank" rel="noreferrer">{s.title}</a>
                  ))}
                </p>
              </section>
            )}

            {result && (
              <section className={`verdict ${off <= Math.ceil(error95) ? "" : "missed"}`} role="status">
                <h2>{off <= Math.ceil(error95) ? "The paper got it right." : "That reading was off."}</h2>
                <p>
                  You read <b>{round(result.read)}</b>. The computer says <b>{round(result.truth)}</b>. That is {off > 100 ? "more than 100" : off.toFixed(1)}% apart, for{" "}
                  {tool!.dials.map((d) => `${d.label.toLowerCase()} ${format(numbers[d.name])} ${d.unit}`.trim()).join(" and ")}.
                </p>
              </section>
            )}

            <section className="device" aria-label="App version">
              {code ? <Renderer library={library} response={code} isStreaming={streaming} onParseResult={onParse} /> : <p className="waiting">{streaming ? "Writing your calculator…" : "Ask a question to start."}</p>}
              {code && (
                <details>
                  <summary>{source === "live" ? "See the OpenUI code the AI wrote" : "See the OpenUI code (saved example)"}</summary>
                  <pre>{code}</pre>
                </details>
              )}
            </section>
          </>
        ) : (
          <form className="slip" onSubmit={(e) => { e.preventDefault(); restore(); }}>
            <h2>No power. Use the paper.</h2>
            <p>Drag the red dots until the ruler crosses these numbers on the outer scales. The red number by each dot shows where it is now.</p>
            {tool!.dials.map((d) => (
              <label key={d.name}>
                {d.label}
                <span><input type="number" step="any" min={d.min} max={d.max} required value={Number.isNaN(numbers[d.name]) ? "" : (numbers[d.name] ?? "")} onChange={(e) => setNumbers({ ...numbers, [d.name]: e.target.valueAsNumber })} /> {d.unit}</span>
              </label>
            ))}
            <label className="reading">
              What does the {tool!.answer!.label.toLowerCase()} scale say?
              <span><input type="number" step="any" value={reading} onChange={(e) => setReading(e.target.value)} /> {tool!.answer!.unit}</span>
            </label>
            <div>
              <button disabled={!reading.trim()}>Check my reading</button>
              <button type="button" className="plain" onClick={shuffle}>New numbers</button>
            </div>
          </form>
        )}
      </div>

      <section ref={sheet} className="paper" aria-label="Paper version">
        {compiled?.ok ? (
          <>
            <div className="paper-head">
              <div>
                <h2>{tool!.title}</h2>
                <p>
                  {compiled.sheet.panels.length > 1
                    ? "Lay a ruler across the outer scales and read the middle one. Carry that number to the next step."
                    : "Lay a ruler across the outer scales. The middle scale shows the answer."}
                </p>
              </div>
              {ready && <button className="plain" style={{ visibility: power ? "visible" : "hidden" }} onClick={() => window.print()}>Print</button>}
            </div>
            <Paper sheet={compiled.sheet} reveal={!!result} rulers={rulers} onRuler={(i, r) => setRulers((all) => compiled.sheet.panels.map((_, j) => (j === i ? r : (all[j] ?? { left: 0.5, right: 0.5 }))))} />
            <p className="fine">Expect 19 readings in 20 to be within about {Math.ceil(error95)}%. Calculated for half a millimetre of slip when printed full size.</p>
          </>
        ) : (
          <p className="empty">{compiled && !streaming ? `This one can’t go on paper. ${compiled.reason}` : tool && !tool.answer && !streaming ? "There is no formula here to draw." : "The paper version draws itself when the formula arrives."}</p>
        )}
      </section>
      <div className="night" aria-hidden="true" />
    </main>
  );
}
