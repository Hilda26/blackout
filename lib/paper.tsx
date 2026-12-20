"use client";

import { useRef } from "react";
import type { Panel, Scale, Sheet } from "./compile";

export type Ruler = { left: number; right: number };

const W = 190;
const TOP = 12;
const LENGTH = 200;
const H = TOP + LENGTH + 12;
const yOf = (p: number) => TOP + (1 - p) * LENGTH;

function ScaleMarks({ scale, x, side }: { scale: Scale; x: number; side: -1 | 1 }) {
  const heights = scale.ticks.map((t) => t.y);
  const titleX = x + side * 15.8;
  return (
    <g className={`scale ${scale.role}`}>
      <line x1={x} x2={x} y1={yOf(Math.max(...heights))} y2={yOf(Math.min(...heights))} />
      {scale.ticks.map((t) => (
        <g key={t.value}>
          <line x1={x} x2={x + side * (t.text ? 3.2 : t.rank % 2 ? 1.5 : 2.2)} y1={yOf(t.y)} y2={yOf(t.y)} />
          {t.text && (
            <text x={x + side * 4.2} y={yOf(t.y)} dy="1.25" textAnchor={side === 1 ? "start" : "end"}>
              {t.text}
            </text>
          )}
        </g>
      ))}
      <text className="scale-title" textAnchor={side === 1 ? "start" : "end"} transform={`translate(${titleX} ${yOf(Math.max(...heights))}) rotate(${side === 1 ? 90 : -90})`}>
        {scale.label}
        {scale.unit && !(scale.unit.length > 2 && scale.label.toLowerCase().includes(scale.unit.toLowerCase())) && ` (${scale.unit})`}
      </text>
    </g>
  );
}

const show = (n: number) => Number(n.toPrecision(3)).toLocaleString("en-US");

export function Paper({ sheet, rulers, onRuler, reveal = false }: { sheet: Sheet; rulers: Ruler[]; onRuler: (panel: number, ruler: Ruler) => void; reveal?: boolean }) {
  const svg = useRef<SVGSVGElement>(null);
  const width = W / sheet.panels.length;
  const heightAt = (e: React.PointerEvent) => {
    const m = svg.current!.getScreenCTM()!;
    const y = (e.clientY - m.f) / m.d;
    return Math.min(1.02, Math.max(-0.02, 1 - (y - TOP) / LENGTH));
  };

  const draw = (panel: Panel, i: number) => {
    const x0 = i * width + 21;
    const x1 = (i + 1) * width - 21;
    const ruler = rulers[i] ?? { left: 0.5, right: 0.5 };
    const slope = (yOf(ruler.right) - yOf(ruler.left)) / (x1 - x0);
    const at = (x: number) => yOf(ruler.left) + slope * (x - x0);
    const reach = sheet.panels.length > 1 ? 16.5 : 18.5;
    const handle = (end: "left" | "right", x: number) => {
      const scale = panel[end];
      const [own, other, pivot] = end === "left" ? [x0, x1, ruler.right] : [x1, x0, ruler.left];
      // The handle sits outside the scale, so work back to the height where the ruler meets it.
      const drag = (e: React.PointerEvent) => pivot + ((heightAt(e) - pivot) * (own - other)) / (x - other);
      return (
        <>
        <text className="dot-tag" x={end === "left" ? 0.6 : W - 0.6} y={at(x) - 7.2} textAnchor={end === "left" ? "start" : "end"} aria-hidden="true">
          {show(scale.at(ruler[end]))}
        </text>
        <circle
          className="handle"
          r="2.5"
          cx={x}
          cy={at(x)}
          tabIndex={0}
          role="slider"
          aria-label={`Ruler on ${scale.label}`}
          aria-orientation="vertical"
          aria-valuenow={Number(scale.at(ruler[end]).toPrecision(3))}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && onRuler(i, { ...ruler, [end]: drag(e) })}
          onKeyDown={(e) => {
            const move = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
            if (!move) return;
            e.preventDefault();
            const next = ruler[end] + move * (e.shiftKey ? 0.02 : 0.0015);
            onRuler(i, { ...ruler, [end]: Math.min(1.02, Math.max(-0.02, next)) });
          }}
        />
        </>
      );
    };
    return (
      <g key={i}>
        {sheet.panels.length > 1 && (
          <text className="step" x={(x0 + x1) / 2} y="5" textAnchor="middle">
            Step {i + 1}
          </text>
        )}
        <ScaleMarks scale={panel.left} x={x0} side={-1} />
        <ScaleMarks scale={panel.right} x={x1} side={1} />
        <ScaleMarks scale={panel.mid} x={x0 + (x1 - x0) * panel.midX} side={panel.midX > 0.5 ? -1 : 1} />
        <g className="ruler">
          <rect
            className="rule"
            width={Math.hypot(x1 - x0 + 2 * reach, at(x1 + reach) - at(x0 - reach))}
            height="9"
            transform={`translate(${x0 - reach} ${at(x0 - reach)}) rotate(${(Math.atan(slope) * 180) / Math.PI})`}
          />
          <line className="edge" x1={x0 - reach} x2={x1 + reach} y1={at(x0 - reach)} y2={at(x1 + reach)} />
          {handle("left", x0 - reach)}
          {handle("right", x1 + reach)}
          {reveal && (() => {
            const at2 = ruler.left + (ruler.right - ruler.left) * panel.midX;
            const xm = x0 + (x1 - x0) * panel.midX, labelSide = panel.midX > 0.5 ? -1 : 1;
            return (
              <text className="dot-tag cross" x={xm - labelSide * 4.2} y={yOf(at2)} dy="1.5" textAnchor={labelSide === 1 ? "end" : "start"} aria-hidden="true">
                {show(panel.mid.at(at2))}
              </text>
            );
          })()}
        </g>
      </g>
    );
  };

  return (
    <svg ref={svg} className="sheet" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Paper calculator for ${sheet.answer.label}`}>
      {sheet.panels.map(draw)}
    </svg>
  );
}
