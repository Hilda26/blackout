"use client";

import { createLibrary, defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { format } from "./compile";

const Dial = defineComponent({
  name: "Dial",
  description: "A number the person can change. Bind value to a $variable.",
  props: z.object({
    label: z.string(),
    value: reactive(z.number()),
    min: z.number(),
    max: z.number(),
    step: z.number().optional(),
    unit: z.string().optional(),
  }),
  component: ({ props }) => {
    const field = useStateField(props.label, props.value);
    const value = Number(field.value ?? props.min);
    return (
      <label className="dial">
        <span className="dial-label">{props.label}</span>
        <output>
          {format(value)} <small>{props.unit}</small>
        </output>
        <input
          type="range"
          aria-label={props.label}
          min={props.min}
          max={props.max}
          step={props.step ?? "any"}
          value={value}
          style={{ "--fill": `${((value - props.min) / (props.max - props.min)) * 100}%` } as React.CSSProperties}
          onChange={(e) => field.setValue(Number(e.target.value) as any)}
        />
      </label>
    );
  },
});

const Answer = defineComponent({
  name: "Answer",
  description: "The single result. value is a live formula over the $variables.",
  props: z.object({ label: z.string(), value: z.number(), unit: z.string().optional() }),
  component: ({ props }) => (
    <div className="answer" aria-live="polite">
      <span>{props.label}</span>
      <strong>
        {Number.isFinite(props.value) ? new Intl.NumberFormat("en", { maximumSignificantDigits: 3 }).format(props.value) : "–"} <small>{props.unit}</small>
      </strong>
    </div>
  ),
});

const Tip = defineComponent({
  name: "Tip",
  description: "One short sentence stating an assumption or how to measure something.",
  props: z.object({ text: z.string() }),
  component: ({ props }) => <p className="tip">{props.text}</p>,
});

const Tool = defineComponent({
  name: "Tool",
  description: "The calculator. Holds the dials, then one Answer, then one Tip.",
  props: z.object({ title: z.string(), children: z.array(z.union([Dial.ref, Answer.ref, Tip.ref])) }),
  component: ({ props, renderNode }) => (
    <section className="tool">
      <h2>{props.title}</h2>
      {renderNode(props.children)}
    </section>
  ),
});

export const library = createLibrary({ root: "Tool", components: [Tool, Dial, Answer, Tip] });
