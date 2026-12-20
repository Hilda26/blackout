import { generateSystemPrompt, type LibrarySpec } from "@openuidev/lang-core";
import { examples } from "@/lib/examples";
import spec from "@/lib/library.spec.json";
import { lookUp, lookupEnabled } from "@/lib/monid";

const system = generateSystemPrompt({
  cloud: true,
  library: spec as unknown as LibrarySpec,
  promptOptions: {
    preamble:
      "You turn a practical question into a small calculator. The calculator is also compiled into a paper chart read with a ruler, so the formula must follow strict limits.",
    additionalRules: [
      "Use 2 to 4 Dials, exactly one Answer, then one Tip, in that order.",
      "Declare each $variable with a realistic default, and bind it to one Dial.",
      "Write the Answer formula directly using only + - * / with $variables and number constants.",
      "Use each $variable exactly once in the formula. Never use powers, conditions, @functions or percentages of the same variable.",
      "If the exact formula would break these limits, use a sound simplification and state it in the Tip.",
      "Give every Dial a min above 0 and a max no more than about 25 times the min. Use everyday units.",
      "Keep labels under 25 characters.",
      "If real figures from the web are supplied, use them for the Dial defaults (converted to your units) and name where they came from in the Tip. Never invent a source.",
      "Do not make calculators for medicine doses or other decisions where a small reading error could hurt someone. Make a Tool with only a Tip that says why.",
    ],
    examples: examples.map((e) => `User: ${e.ask}\n${e.code}`),
  },
});

export async function GET() {
  return Response.json({ lookup: lookupEnabled() });
}

export async function POST(request: Request) {
  const key = process.env.THESYS_API_KEY;
  if (!key) return Response.json({ error: "No AI key is set up yet, so only the saved examples work." }, { status: 503 });
  const body = await request.json().catch(() => ({}));
  const ask = String(body.ask ?? "").trim();
  if (!ask || ask.length > 400) return Response.json({ error: "Ask a question of up to 400 characters." }, { status: 400 });

  // Optional: ask the web for real figures through Monid before the AI writes the calculator.
  const found = body.lookup ? await lookUp(ask, request.signal) : null;
  const upstream = await fetch("https://api.thesys.dev/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.BLACKOUT_MODEL || "google/gemini-3.6-flash-free",
      stream: true,
      messages: [
        { role: "system", content: system },
        { role: "user", content: found ? `${ask}\n\nReal figures found on the web (use them for the Dial defaults):\n${found.facts}` : ask },
      ],
    }),
    signal: request.signal,
  });
  if (!upstream.ok || !upstream.body) {
    console.error("Gateway error", upstream.status, (await upstream.text()).slice(0, 500));
    return Response.json({ error: `The AI service returned an error (${upstream.status}). Try again in a moment.` }, { status: 502 });
  }

  let buffer = "";
  const text = upstream.body.pipeThrough(new TextDecoderStream()).pipeThrough(
    new TransformStream<string, string>({
      transform(chunk, out) {
        buffer += chunk;
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines) {
          if (!line.startsWith("data:") || line.includes("[DONE]")) continue;
          try {
            const event = JSON.parse(line.slice(5));
            // The Gateway can report a failure inside a 200 stream.
            if (event.error) {
              console.error("Gateway stream error", JSON.stringify(event.error).slice(0, 500));
              out.error(new Error("Gateway stream error"));
              return;
            }
            const delta = event.choices?.[0]?.delta?.content;
            if (delta) out.enqueue(delta);
          } catch {
            console.error("Unreadable stream line", line.slice(0, 200));
          }
        }
      },
    }),
  );
  return new Response(text.pipeThrough(new TextEncoderStream()), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...(found ? { "X-Lookup": Buffer.from(JSON.stringify({ answer: found.answer, sources: found.sources })).toString("base64") } : {}) } });
}
