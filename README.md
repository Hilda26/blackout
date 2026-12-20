# Blackout

Ask for a calculator. Get a working app, and a paper version you can keep using when the power goes out.

An AI model writes a small calculator in [OpenUI Lang](https://www.openui.com/docs/openui-lang/syntax). OpenUI renders it as an app. At the same time, Blackout compiles the same live formula into a **nomogram**: a chart that gives the answer when a ruler is laid across it.

![Blackout: a battery calculator beside its paper chart](docs/blackout.png)

## Try it

Live: https://blackout-zeta-roan.vercel.app

To run it yourself:

You need Node.js 22.18 or later.

```bash
npm install
npm run build
npm start
```

Open http://localhost:3210. The saved examples work without a key. To ask your own questions, copy `.env.example` to `.env.local` and add a free OpenUI key.

Use the production build above for demos. In our testing, `npm run dev` sometimes ignored clicks.

## How it works

1. The model streams OpenUI Lang: dials bound to `$variables`, and one `Answer` formula.
2. OpenUI's own parser turns the formula into a tree.
3. `lib/compile.ts` turns each `+ - * /` between two dials into three scales. Sums use linear scales. Products use logarithmic scales. Constants relabel a scale.
4. The ruler crosses the middle scale at the answer. Longer formulas take up to three steps.

## Real numbers from the web (Monid)

Tick "Look up real numbers on the web first" and the server asks Monid's Tavily web search for real figures about your question, such as a generator's tank size. The AI uses them as the calculator's starting numbers, and the page shows the answer with its sources. Set `MONID_API_KEY` in `.env.local` to turn it on. Without the key the option is hidden and everything else works. Lookups are cached for a day and capped at 150 a day.

## Limits

- Only adding, subtracting, multiplying and dividing, with each dial used once. Anything else is refused, with the reason.
- The accuracy shown on each sheet is calculated for half a millimetre of slip. It has not been measured on printed paper.
- Do not use it for medicine doses or anything where a small reading error could hurt someone.

## Tests

```bash
npm test
```

The tests compare the chart geometry with ordinary arithmetic across 12 kinds of formula, 500 random inputs each.
