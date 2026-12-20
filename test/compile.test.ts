import assert from "node:assert/strict";
import { test } from "node:test";
import { createParser } from "@openuidev/lang-core";
import { compile, evaluate, extract, readSheet, type Dial } from "../lib/compile.ts";
import { examples } from "../lib/examples.ts";

const prop = (type: string) => ({ type });
const schema: any = {
  $defs: {
    Tool: { type: "object", properties: { title: prop("string"), children: { type: "array", items: {} } }, required: ["title", "children"] },
    Dial: { type: "object", properties: { label: prop("string"), value: {}, min: prop("number"), max: prop("number"), step: prop("number"), unit: prop("string") }, required: ["label", "value", "min", "max"] },
    Answer: { type: "object", properties: { label: prop("string"), value: {}, unit: prop("string") }, required: ["label", "value"] },
    Tip: { type: "object", properties: { text: prop("string") }, required: ["text"] },
  },
};
const load = (code: string) => extract(createParser(schema, "Tool").parse(code).root);
const build = (formula: string, ranges: Record<string, [number, number]>) => {
  const names = Object.keys(ranges);
  const code = [
    `root = Tool("t", [${names.join(", ")}, out])`,
    ...names.map((n) => `$${n} = ${ranges[n][0]}`),
    ...names.map((n) => `${n} = Dial("${n}", $${n}, ${ranges[n][0]}, ${ranges[n][1]})`),
    `out = Answer("out", ${formula})`,
  ].join("\n");
  const tool = load(code);
  return { ...tool, compiled: compile(tool.answer!.ast, tool.dials, tool.answer!) };
};
const pick = (dials: Dial[], r: () => number) => Object.fromEntries(dials.map((d) => [d.name, d.min + r() * (d.max - d.min)]));
/** Repeatable random numbers. */
const seeded = (s = 7) => () => ((s = (s * 48271) % 2147483647) / 2147483647);

const cases: [string, Record<string, [number, number]>][] = [
  ["$a * $b", { a: [2, 50], b: [1, 30] }],
  ["$a / $b", { a: [100, 5000], b: [20, 1000] }],
  ["$a + $b", { a: [0, 100], b: [-20, 60] }],
  ["$a - $b", { a: [500, 4000], b: [0, 300] }],
  ["$a * 0.85 / $b", { a: [200, 5000], b: [20, 1000] }],
  ["100 - $a * $b / 10", { a: [1, 9], b: [2, 40] }],
  ["($a + $b) * $c", { a: [10, 90], b: [5, 50], c: [1, 12] }],
  ["($a - 10) / ($b + 5)", { a: [20, 300], b: [1, 40] }],
  ["60 / $a + $b", { a: [2, 20], b: [1, 15] }],
  ["$a / ($b * $c)", { a: [500, 10000], b: [1, 20], c: [10, 150] }],
  ["$a * $b / $c + $d", { a: [1, 10], b: [1, 10], c: [2, 20], d: [1, 30] }],
  ["-$a + $b", { a: [1, 10], b: [1, 30] }],
];
for (const [formula, ranges] of cases) {
  test(`paper agrees with arithmetic: ${formula}`, () => {
    const { compiled, dials, answer } = build(formula, ranges);
    assert.ok(compiled.ok, !compiled.ok ? compiled.reason : "");
    const r = seeded();
    for (let i = 0; i < 500; i++) {
      const values = pick(dials, r);
      const truth = evaluate(answer!.ast, values);
      assert.ok(Math.abs(readSheet(compiled.sheet, values) - truth) <= 1e-6 * Math.max(1, Math.abs(truth)));
    }
    for (const p of compiled.sheet.panels)
      for (const s of [p.left, p.right, p.mid]) {
        assert.ok(s.ticks.filter((t) => t.text).length >= 3, `${s.label} has too few labels`);
        for (const t of s.ticks) {
          assert.ok(t.y > -1e-6 && t.y < 1 + 1e-6);
          assert.ok(Math.abs(s.at(t.y) - t.value) <= 1e-6 * Math.max(1, Math.abs(t.value)));
        }
      }
  });
}

test("refuses what a ruler cannot do, with a reason", () => {
  const no = (f: string, r: Record<string, [number, number]>, why: RegExp) => {
    const { compiled } = build(f, r);
    assert.ok(!compiled.ok && why.test(compiled.reason), JSON.stringify(compiled));
  };
  no("$a * $a + $b", { a: [1, 5], b: [1, 5] }, /more than once/);
  no("$a * $b", { a: [0, 5], b: [1, 5] }, /above zero/);
  no("$a > $b ? 1 : 2", { a: [1, 5], b: [1, 5] }, /other than adding/);
  no("$a * 2", { a: [1, 5] }, /at least two dials/);
});

for (const example of examples) {
  test(`reading error is small: ${example.id}`, (t) => {
    const tool = load(example.code);
    const compiled = compile(tool.answer!.ast, tool.dials, tool.answer!);
    assert.ok(compiled.ok);
    const r = seeded();
    // Half a millimetre of slip on a 210 mm scale, at every placement and reading.
    const wobble = () => (0.5 / 210) * Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
    const errors = Array.from({ length: 4000 }, () => {
      const values = pick(tool.dials, r);
      const truth = evaluate(tool.answer!.ast, values);
      return Math.abs(readSheet(compiled.sheet, values, wobble) / truth - 1) * 100;
    }).sort((a, b) => a - b);
    t.diagnostic(`typical ${errors[2000].toFixed(2)}%, 95% within ${errors[3800].toFixed(2)}%`);
    assert.ok(errors[2000] < 3);
  });
}
