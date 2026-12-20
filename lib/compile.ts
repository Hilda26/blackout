/**
 * Compiles an OpenUI Lang expression into a nomogram: a paper chart that
 * computes the expression when a straight edge is laid across it.
 *
 * Each + - * / between two changing quantities becomes one panel with three
 * vertical scales. Sums use linear scales and products use logarithmic scales,
 * so the point where the ruler crosses the middle scale is the result.
 * Constants never need a scale of their own; they relabel an existing one.
 */

export type Ast = { k: string; [key: string]: any };
export type Dial = { name: string; label: string; unit: string; min: number; max: number; step: number };
export type Tick = { value: number; y: number; rank: number; text?: string };
export type Scale = {
  label: string;
  unit: string;
  /** "input" is a dial, "carry" is a number brought from or to another panel. */
  role: "input" | "carry" | "answer";
  dial?: string;
  step?: number;
  ticks: Tick[];
  /** Height on the scale, 0 at the bottom and 1 at the top. */
  pos: (value: number) => number;
  /** Value found at a height. */
  at: (y: number) => number;
};
export type Panel = { left: Scale; right: Scale; mid: Scale; midX: number };
export type Sheet = { panels: Panel[]; answer: { label: string; unit: string } };
export type Compiled = { ok: true; sheet: Sheet } | { ok: false; reason: string };

class Refusal extends Error {}

type Fn = (x: number) => number;
type Quantity = {
  /** What the reader sees on the scale. */
  lo: number;
  hi: number;
  /** Seen number to the value used in the formula, and back. */
  to: Fn;
  from: Fn;
  uses: string[];
  dial?: Dial;
  panel?: number;
};
type Node = { constant: number } | Quantity;
type Draft = { left: Quantity; right: Quantity; f: Fn; g: Fn; fInv: Fn; gInv: Fn; f0: number; g0: number; eL: number; eR: number; out: Quantity; rawOut: Fn; outRaw: Fn };

const isConst = (n: Node): n is { constant: number } => "constant" in n;

const OPS: Record<string, (a: number, b: number) => number> = {
  "+": (a, b) => a + b,
  "-": (a, b) => a - b,
  "*": (a, b) => a * b,
  "/": (a, b) => a / b,
};

/** Evaluates the same expression with ordinary arithmetic, to check the paper against. */
export function evaluate(ast: Ast, values: Record<string, number>): number {
  switch (ast.k) {
    case "Num":
      return ast.v;
    case "StateRef":
      return Number(values[ast.n]);
    case "UnaryOp":
      return -evaluate(ast.operand, values);
    case "BinOp":
      return OPS[ast.op](evaluate(ast.left, values), evaluate(ast.right, values));
    case "Comp":
      if (ast.name === "Round") return evaluate(ast.args[0], values);
  }
  return NaN;
}

export function compile(ast: Ast, dials: Dial[], answer: { label: string; unit: string }): Compiled {
  const drafts: Draft[] = [];

  function unary(q: Quantity, f: Fn, inv: Fn): Quantity {
    if (q.panel === undefined) return { ...q, to: (x) => f(q.to(x)), from: (x) => q.from(inv(x)) };
    // A constant applied to a result just relabels that result's scale.
    const d = drafts[q.panel];
    const { rawOut, outRaw } = d;
    d.rawOut = (x) => f(rawOut(x));
    d.outRaw = (x) => outRaw(inv(x));
    const a = f(q.lo);
    const b = f(q.hi);
    d.out = { ...q, lo: Math.min(a, b), hi: Math.max(a, b) };
    return d.out;
  }

  function join(op: string, a: Quantity, b: Quantity): Quantity {
    const shared = a.uses.find((u) => b.uses.includes(u));
    if (shared) {
      const label = dials.find((d) => d.name === shared)?.label ?? shared;
      throw new Refusal(`"${label}" appears more than once in the formula, and one ruler line can only read it once.`);
    }
    const product = op === "*" || op === "/";
    const sign = op === "-" || op === "/" ? -1 : 1;
    if (product && [a.to(a.lo), a.to(a.hi), b.to(b.lo), b.to(b.hi)].some((v) => !(v > 0))) {
      throw new Refusal("Multiplying and dividing on paper needs every value to stay above zero.");
    }
    const F: Fn = product ? Math.log : (x) => x;
    const Finv: Fn = product ? Math.exp : (x) => x;
    const f: Fn = (x) => F(a.to(x));
    const g: Fn = (x) => sign * F(b.to(x));
    const [f0, f1] = [f(a.lo), f(a.hi)].sort((x, y) => x - y);
    const [g0, g1] = [g(b.lo), g(b.hi)].sort((x, y) => x - y);
    if (!(f1 > f0) || !(g1 > g0)) throw new Refusal("Every dial needs a range to move through.");
    // Keep the middle scale clear of the outer two by shortening the less influential one.
    const widest = Math.max(f1 - f0, g1 - g0);
    const eL = Math.max(f1 - f0, widest * 0.4);
    const eR = Math.max(g1 - g0, widest * 0.4);
    const out: Quantity = {
      lo: Finv(f0 + g0),
      hi: Finv(f1 + g1),
      to: (x) => x,
      from: (x) => x,
      uses: [...a.uses, ...b.uses],
      panel: drafts.length,
    };
    drafts.push({
      left: a,
      right: b,
      f,
      g,
      fInv: (y) => a.from(Finv(y)),
      gInv: (y) => b.from(Finv(sign * y)),
      f0,
      g0,
      eL,
      eR,
      out,
      rawOut: Finv,
      outRaw: F,
    });
    return out;
  }

  function walk(node: Ast): Node {
    if (node?.k === "Num") return { constant: node.v };
    if (node?.k === "StateRef") {
      const dial = dials.find((d) => d.name === node.n);
      if (!dial) throw new Refusal(`The formula uses ${node.n}, which has no dial.`);
      return { lo: dial.min, hi: dial.max, to: (x) => x, from: (x) => x, uses: [dial.name], dial };
    }
    if (node?.k === "Comp" && node.name === "Round") return walk(node.args[0]);
    if (node?.k === "UnaryOp" && node.op === "-") return walk({ k: "BinOp", op: "*", left: { k: "Num", v: -1 }, right: node.operand });
    if (node?.k !== "BinOp" || !OPS[node.op]) {
      throw new Refusal("This formula uses something other than adding, subtracting, multiplying and dividing.");
    }
    const { op } = node;
    const a = walk(node.left);
    const b = walk(node.right);
    if (isConst(a) && isConst(b)) return { constant: OPS[op](a.constant, b.constant) };
    if (isConst(b) && !isConst(a)) {
      const c = b.constant;
      if (c === 0 && (op === "*" || op === "/")) throw new Refusal("The formula multiplies or divides by zero.");
      const inverse = { "+": "-", "-": "+", "*": "/", "/": "*" }[op as "+"]!;
      return unary(a, (x) => OPS[op](x, c), (y) => OPS[inverse](y, c));
    }
    if (isConst(a) && !isConst(b)) {
      const c = a.constant;
      if (c === 0 && (op === "*" || op === "/")) throw new Refusal("The formula multiplies by zero.");
      if (op === "/" && b.to(b.lo) * b.to(b.hi) <= 0) throw new Refusal("The formula could divide by zero.");
      if (op === "+") return unary(b, (x) => c + x, (y) => y - c);
      if (op === "-") return unary(b, (x) => c - x, (y) => c - y);
      if (op === "*") return unary(b, (x) => c * x, (y) => y / c);
      return unary(b, (x) => c / x, (y) => c / y);
    }
    return join(op, a as Quantity, b as Quantity);
  }

  try {
    const result = walk(ast);
    if (isConst(result) || result.panel === undefined) {
      throw new Refusal("A paper calculator needs at least two dials in the formula.");
    }
    const last = result.panel;
    if (drafts.length > 3) throw new Refusal("This formula needs more than three ruler steps, too many to read comfortably.");

    const side = (q: Quantity, pos: Fn, at: Fn): Scale => ({
      label: q.dial ? q.dial.label : `Number from step ${q.panel! + 1}`,
      unit: q.dial?.unit ?? "",
      role: q.dial ? "input" : "carry",
      dial: q.dial?.name,
      step: q.panel,
      ticks: ticks(q.lo, q.hi, pos),
      pos,
      at,
    });

    const panels = drafts.map((d, i): Panel => {
      const total = d.eL + d.eR;
      const pos: Fn = (v) => (d.outRaw(v) - d.f0 - d.g0) / total;
      const at: Fn = (y) => d.rawOut(y * total + d.f0 + d.g0);
      return {
        left: side(d.left, (v) => (d.f(v) - d.f0) / d.eL, (y) => d.fInv(y * d.eL + d.f0)),
        right: side(d.right, (v) => (d.g(v) - d.g0) / d.eR, (y) => d.gInv(y * d.eR + d.g0)),
        mid: {
          label: i === last ? answer.label : `Carry to step ${drafts.findIndex((x) => x.left.panel === i || x.right.panel === i) + 1}`,
          unit: i === last ? answer.unit : "",
          role: i === last ? "answer" : "carry",
          step: i,
          ticks: ticks(d.out.lo, d.out.hi, pos),
          pos,
          at,
        },
        midX: d.eR / total,
      };
    });
    const numbers = panels.flatMap((p) => [p.left, p.right, p.mid]).flatMap((s) => [s.pos(s.at(0.5)), s.ticks.length]);
    if (numbers.some((n) => !Number.isFinite(n) || n === 0)) throw new Refusal("The dial ranges do not produce a readable scale.");
    return { ok: true, sheet: { panels, answer } };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, reason: error.message };
    throw error;
  }
}

/** Where the ruler crosses the middle scale, from the two heights it is laid on. */
export const crossing = (panel: Panel, left: number, right: number) => left + (right - left) * panel.midX;

/**
 * Works the sheet the way a person does: place the ruler, read, carry the number on.
 * `wobble` returns a placement or reading slip, as a fraction of the scale height.
 */
export function readSheet(sheet: Sheet, values: Record<string, number>, wobble: () => number = () => 0): number {
  const results: number[] = [];
  const place = (s: Scale) => s.pos(s.dial ? values[s.dial] : results[s.step!]) + wobble();
  for (const panel of sheet.panels) results.push(panel.mid.at(crossing(panel, place(panel.left), place(panel.right)) + wobble()));
  return results[results.length - 1];
}

/** Marks a scale with round numbers, as finely as the spacing allows. */
export function ticks(lo: number, hi: number, pos: Fn, minGap = 0.0085, labelGap = 0.021): Tick[] {
  const found = new Map<number, Tick>();
  /** Marks that are labelled together or not at all, so a scale never shows a lone odd number. */
  const groups: { depth: number; options: number[][] }[] = [];
  const span = hi - lo;
  if (!(span > 0)) return [];
  const eps = span * 1e-9;
  const inside = (v: number) => v >= lo - eps && v <= hi + eps;
  const clean = (v: number) => Number(v.toPrecision(10));
  const add = (v: number, rank: number) => {
    const value = clean(v);
    if (inside(value) && !found.has(value)) found.set(value, { value, y: pos(value), rank });
  };
  const split = (start: number, size: number, depth: number) => {
    if (depth > 5 || start > hi || start + size < lo) return;
    for (const parts of [10, 5, 2]) {
      const part = size / parts;
      const edge = (v: number) => pos(Math.min(hi, Math.max(lo, v)));
      let fits = true;
      for (let i = 0; i < parts && fits; i++) {
        const a = start + i * part;
        if (a >= lo - eps && a + part <= hi + eps) fits = Math.abs(edge(a + part) - edge(a)) >= minGap;
        else if (a < hi && a + part > lo) fits = part < span * 2;
      }
      if (!fits) continue;
      for (let i = 1; i < parts; i++) add(start + i * part, depth * 2 + (parts === 10 && i !== 5 ? 1 : 0));
      const at = (...steps: number[]) => steps.map((i) => clean(start + i * part));
      if (parts === 10) {
        groups.push({ depth, options: [at(5)] });
        groups.push({ depth: depth + 0.5, options: [at(1, 2, 3, 4), at(2, 4), at(2)] });
        groups.push({ depth: depth + 0.5, options: [at(6, 7, 8, 9), at(6, 8)] });
      } else groups.push({ depth, options: [at(...Array.from({ length: parts - 1 }, (_, i) => i + 1))] });
      if (parts === 10) for (let i = 0; i < 10; i++) split(start + i * part, part, depth + 1);
      return;
    }
  };
  const size = 10 ** Math.ceil(Math.log10(Math.max(Math.abs(lo), Math.abs(hi), span)));
  for (let start = Math.floor(lo / size) * size; start <= hi; start += size) {
    add(start, 0);
    split(start, size, 0);
  }
  const labelled: number[] = [];
  /** Alone, only familiar numbers such as 5, 12, 150 or 2,500 are worth a label. */
  const familiar = (v: number) => /^-?(\d|1\.2|1\.5|2\.5)e/.test(v.toExponential());
  const label = (values: number[]) => {
    if (values.length === 1 && !familiar(values[0])) return false;
    const marks = values.map((v) => found.get(v)).filter((t): t is Tick => !!t && !t.text);
    const ys = marks.map((t) => t.y);
    const clear = ys.every((y, i) => [...labelled, ...ys.slice(0, i)].every((other) => Math.abs(other - y) >= labelGap));
    if (!marks.length || !clear) return false;
    for (const t of marks) t.text = format(t.value);
    labelled.push(...ys);
    return true;
  };
  for (const t of [...found.values()].filter((t) => t.rank === 0)) label([t.value]);
  for (const g of groups.sort((a, b) => a.depth - b.depth)) g.options.some(label);
  return [...found.values()].sort((a, b) => a.value - b.value);
}

export const format = (v: number) => new Intl.NumberFormat("en", { maximumSignificantDigits: 6 }).format(v);

/** Finds the dials and the answer formula in a parsed OpenUI program. */
export function extract(root: any): { title: string; dials: Dial[]; answer?: { label: string; unit: string; ast: Ast } } {
  const dials: Dial[] = [];
  let answer: { label: string; unit: string; ast: Ast } | undefined;
  const visit = (node: any) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (node?.type !== "element") return;
    const p = node.props ?? {};
    if (node.typeName === "Dial" && p.value?.k === "StateRef" && Number.isFinite(p.min) && Number.isFinite(p.max) && p.max > p.min) {
      dials.push({ name: p.value.n, label: String(p.label ?? p.value.n), unit: String(p.unit ?? ""), min: p.min, max: p.max, step: Number(p.step) || (p.max - p.min) / 100 });
    }
    if (node.typeName === "Answer" && p.value?.k && !answer) answer = { label: String(p.label ?? "Answer"), unit: String(p.unit ?? ""), ast: p.value };
    visit(p.children);
  };
  visit(root);
  return { title: String(root?.props?.title ?? ""), dials, answer };
}

/** The reading error 95% of attempts stay within, in percent, for half a millimetre of slip on a 200 mm scale. */
export function typicalError(sheet: Sheet, ast: Ast, dials: Dial[], runs = 600): number {
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const slip = () => (0.5 / 200) * Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
  const errors: number[] = [];
  for (let i = 0; i < runs; i++) {
    const values = Object.fromEntries(dials.map((d) => [d.name, d.min + random() * (d.max - d.min)]));
    const error = Math.abs(readSheet(sheet, values, slip) / evaluate(ast, values) - 1) * 100;
    if (Number.isFinite(error)) errors.push(error);
  }
  return errors.sort((a, b) => a - b)[Math.floor(errors.length * 0.95)] ?? 0;
}
