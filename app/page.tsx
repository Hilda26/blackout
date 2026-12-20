"use client";

import { Renderer } from "@openuidev/react-lang";
import { useCallback, useMemo, useRef, useState } from "react";
import { compile, evaluate, extract, format, typicalError } from "@/lib/compile";
import { examples } from "@/lib/examples";
import { library } from "@/lib/library";
import { Paper, type Ruler } from "@/lib/paper";

type Extracted = ReturnType<typeof extract>;
const round = (n: number) => new Intl.NumberFormat("en", { maximumSignificantDigits: 3 }).format(n);

export default function Page() {
  const [ask, setAsk] = useState("");
  const [code, setCode] = useState("");
  const [source, setSource] = useState<"none" | "saved" | "live">("none");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const [tool, setTool] = useState<Extracted | null>(null);
  const [rulers, setRulers] = useState<Ruler[]>([]);
  const [power, setPower] = useState(true);
  const [numbers, setNumbers] = useState<Record<string, number>>({});
  const [reading, setReading] = useState("");
  const [result, setResult] = useState<{ read: number; truth: number } | null>(null);
  const run = useRef(0);
  const abort = useRef<AbortController | null>(null);

  const compiled = useMemo(() => (tool?.answer ? compile(tool.answer.ast, tool.dials, tool.answer) : null), [tool]);
  const error95 = useMemo(() => (compiled?.ok && tool?.answer ? typicalError(compiled.sheet, tool.answer.ast, tool.dials) : 0), [compiled, tool]);

  const begin = () => {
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
    if (!ask.trim()) return;
    const id = begin();
    setSource("live");
    abort.current = new AbortController();
    try {
      const response = await fetch("/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ask }), signal: abort.current.signal });
      if (!response.ok) throw new Error((await response.json()).error);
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
      for (const s of [panel.left, panel.right]) if (s.dial) next[s.dial] = s.ticks[Math.floor(Math.random() * s.ticks.length)].value;
    setNumbers(next);
    setReading("");
    setResult(null);
  };

  const cutPower = () => {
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
    <main className={power ? "" : "dark"}>
      <header>
        <h1>Blackout</h1>
        <p>Ask for a calculator. Keep using it when the power goes out.</p>
      </header>

      <form onSubmit={generate} inert={!power}>
        <label htmlFor="ask">What do you need to work out?</label>
        <div className="ask">
          <input id="ask" value={ask} maxLength={400} placeholder="How long will my battery last in a power cut?" onChange={(e) => setAsk(e.target.value)} />
          <button disabled={streaming || !ask.trim()}>{streaming ? "Making it…" : "Make it"}</button>
        </div>
        <div className="saved">
          <span>Saved examples</span>
          {examples.map((e) => (
            <button type="button" key={e.id} onClick={() => playSaved(e)}>
              {e.ask}
            </button>
          ))}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </form>

      <div className="bench">
        <section className="screen" aria-label="App version">
          {power && code && (
            <>
              <Renderer library={library} response={code} isStreaming={streaming} onParseResult={onParse} />
              {result && (
                <div className="verdict" role="status">
                  <h3>{off <= Math.ceil(error95) ? "The paper got it right." : "That reading was off."}</h3>
                  <p>
                    {tool!.dials.map((d) => `${d.label} ${format(numbers[d.name])} ${d.unit}`.trim()).join(", ")}
                  </p>
                  <dl>
                    <div><dt>You read</dt><dd>{round(result.read)}</dd></div>
                    <div><dt>Computer says</dt><dd>{round(result.truth)}</dd></div>
                    <div><dt>Difference</dt><dd>{off.toFixed(1)}%</dd></div>
                  </dl>
                </div>
              )}
              <details>
                <summary>{source === "live" ? "OpenUI Lang from the AI" : "OpenUI Lang (saved example)"}</summary>
                <pre>{code}</pre>
              </details>
            </>
          )}
          {power && !code && !streaming && <p className="empty">The working app appears here.</p>}
          {power && !code && streaming && <p className="empty">Waiting for the first line…</p>}
          {!power && <p className="empty">No power</p>}
        </section>

        <section className="paper" aria-label="Paper version">
          {compiled?.ok ? (
            <>
              <h2>{tool!.title}</h2>
              <p className="how">
                {compiled.sheet.panels.length > 1
                  ? "Lay the ruler across the two outer scales and read the middle one. Carry that number to the next step."
                  : "Lay the ruler across the two outer scales. Read the answer where it crosses the middle one."}
              </p>
              <Paper sheet={compiled.sheet} rulers={rulers} onRuler={(i, r) => setRulers((all) => compiled.sheet.panels.map((_, j) => (j === i ? r : (all[j] ?? { left: 0.5, right: 0.5 }))))} />
              <p className="fine">Expect 19 readings in 20 to be within about {Math.ceil(error95)}%. Calculated for half a millimetre of slip on a full-size A4 print.</p>
            </>
          ) : (
            <p className="empty">{compiled && !streaming ? `This one can’t go on paper. ${compiled.reason}` : streaming ? "Drawing starts when the formula arrives…" : "The paper version appears here."}</p>
          )}
        </section>
      </div>

      {ready && (
        <section className="controls" aria-label="Blackout">
          {power ? (
            <>
              <button className="switch" onClick={cutPower}>Cut the power</button>
              <button onClick={() => window.print()}>Print the paper</button>
            </>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); restore(); }}>
              {tool!.dials.map((d) => (
                <label key={d.name}>
                  {d.label}
                  <span><input type="number" step="any" min={d.min} max={d.max} required value={Number.isNaN(numbers[d.name]) ? "" : (numbers[d.name] ?? "")} onChange={(e) => setNumbers({ ...numbers, [d.name]: e.target.valueAsNumber })} /> {d.unit}</span>
                </label>
              ))}
              <button type="button" onClick={shuffle}>New numbers</button>
              <label className="reading">
                Your reading
                <span><input type="number" step="any" value={reading} onChange={(e) => setReading(e.target.value)} /> {tool!.answer!.unit}</span>
              </label>
              <button className="switch">Restore power{reading ? " and check" : ""}</button>
            </form>
          )}
        </section>
      )}
    </main>
  );
}
