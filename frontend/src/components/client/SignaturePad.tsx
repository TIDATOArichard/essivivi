"use client";

import React, { useRef, useState } from "react";

interface SignaturePadProps {
  onChangeSvg: (svgString: string) => void;
}

export default function SignaturePad({ onChangeSvg }: SignaturePadProps) {
  const [strokes, setStrokes] = useState<Array<Array<[number, number]>>>([]);
  const drawingRef = useRef(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const getRelativePoint = (
    e: React.PointerEvent<SVGSVGElement>
  ): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [
      Math.round(e.clientX - rect.left),
      Math.round(e.clientY - rect.top),
    ];
  };

  const emitSvg = (nextStrokes: Array<Array<[number, number]>>) => {
    if (nextStrokes.length === 0) {
      onChangeSvg("");
      return;
    }
    const paths = nextStrokes
      .filter((pts) => pts.length > 1)
      .map(
        (pts) =>
          `<path d="M ${pts.map(([x, y]) => `${x} ${y}`).join(" L ")}" fill="none" stroke="#06b6d4" stroke-width="3" stroke-linecap="round"/>`
      )
      .join("");
    onChangeSvg(
      paths
        ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 130">${paths}</svg>`
        : ""
    );
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getRelativePoint(e);
    setStrokes((prev) => [...prev, [pt]]);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drawingRef.current) return;
    const pt = getRelativePoint(e);
    setStrokes((prev) => {
      if (prev.length === 0) return prev;
      const copy = [...prev];
      copy[copy.length - 1] = [...copy[copy.length - 1], pt];
      return copy;
    });
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    emitSvg(strokes);
  };

  const handleClear = () => {
    setStrokes([]);
    onChangeSvg("");
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-slate-600 dark:text-slate-300">
          Signature tactile du client sur l&apos;écran :
        </span>
        <button
          type="button"
          onClick={handleClear}
          className="text-rose-500 hover:underline font-semibold"
        >
          Effacer
        </button>
      </div>
      <svg
        ref={svgRef}
        viewBox="0 0 320 130"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className="w-full h-32 rounded-xl border-2 border-dashed border-cyan-500/40 bg-white dark:bg-slate-950 touch-none cursor-crosshair"
      >
        {strokes.map((pts, idx) =>
          pts.length > 1 ? (
            <polyline
              key={idx}
              fill="none"
              stroke="#06b6d4"
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={pts.map(([x, y]) => `${x},${y}`).join(" ")}
            />
          ) : null
        )}
      </svg>
    </div>
  );
}
