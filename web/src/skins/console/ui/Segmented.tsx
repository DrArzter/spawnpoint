import { useLayoutEffect, useRef } from "react";

import { Icon, type IconName } from "../../../icons";
import { cx } from "../../../lib/cx";

export type SegmentOption<Value extends string> = Readonly<{ value: Value; label: string; count?: number; /** What the choice means, as its tooltip; for a refused option, why it cannot be chosen. */ hint?: string; /** An icon that shows the option (a Choice option, ADR-0115 amendment); a worded button still draws none. */ icon?: IconName; /** Refused: it stays focusable and says why (`hint`), and choosing it does nothing. */ disabled?: boolean }>;

/** How far a track scrolls so its chosen segment shows whole: 0 when it already does. */
export function scrollToShow(track: Readonly<{ scrollLeft: number; clientWidth: number }>, segment: Readonly<{ offsetLeft: number; offsetWidth: number }>): number {
  if (segment.offsetLeft < track.scrollLeft) return segment.offsetLeft - track.scrollLeft;
  const end = segment.offsetLeft + segment.offsetWidth - (track.scrollLeft + track.clientWidth);
  return Math.max(end, 0);
}

/**
 * One value out of a few, as a pill track: a metric range, a backup wipe, an
 * invitation audience, a palette. A radio group by default; `pressed` for
 * toggles that filter. It scrolls sideways without a scrollbar when it
 * overflows (data-scroll), and keeps the chosen segment in view.
 */
export function Segmented<Value extends string>({ label, options, value, onChange, className }: Readonly<{
  label: string;
  options: readonly SegmentOption<Value>[];
  value: Value;
  onChange: (value: Value) => void;
  className?: string;
}>) {
  const track = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const row = track.current;
    const chosen = row?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (!row || !chosen) return;
    const by = scrollToShow(row, chosen);
    if (by !== 0) row.scrollLeft += by;
  }, [value]);
  // A26: the chosen segment's fill is one thumb that glides from the old segment to the new one. Until it is
  // measured (and where nothing is chosen) the segment draws its own fill, so the choice always shows.
  useLayoutEffect(() => {
    const row = track.current;
    const mark = thumb.current;
    const chosen = row?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (!row || !mark) return;
    if (!chosen) { delete row.dataset.thumb; return; }
    const place = () => {
      mark.style.width = `${chosen.offsetWidth}px`;
      mark.style.translate = `${chosen.offsetLeft}px 0`;
    };
    place();
    row.dataset.thumb = "";
    // The first placement does not glide; every later one does.
    const frame = window.requestAnimationFrame(() => { mark.dataset.glide = ""; });
    // A font that loads late or a resize changes the segment widths; the thumb follows.
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    resized?.observe(row);
    resized?.observe(chosen);
    return () => { window.cancelAnimationFrame(frame); resized?.disconnect(); };
  }, [value, options]);
  // The arrow keys step over a refused option, so it can never be chosen by moving past it.
  const move = (step: number) => {
    const at = options.findIndex((option) => option.value === value);
    for (let offset = 1; offset < options.length; offset += 1) {
      const next = options[(at + step * offset + options.length * options.length) % options.length];
      if (next && !next.disabled) { onChange(next.value); return; }
    }
  };
  return (
    <div aria-label={label} className={cx("c-segmented", className)} data-scroll="expected" ref={track} role="radiogroup">
      {/* Laid under the segments on purpose (the gate reads data-layer="glyph" so, as for the tab ink). */}
      <span aria-hidden="true" className="c-segment-thumb" data-layer="glyph" ref={thumb} />
      {options.map((option) => {
        const checked = option.value === value;
        const refused = option.disabled === true && !checked;
        return (
          <button
            aria-checked={checked}
            aria-disabled={refused || undefined}
            className="c-segment"
            data-tip={option.hint}
            key={option.value}
            onClick={() => { if (!refused) onChange(option.value); }}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" || event.key === "ArrowDown") { event.preventDefault(); move(1); }
              if (event.key === "ArrowLeft" || event.key === "ArrowUp") { event.preventDefault(); move(-1); }
            }}
            role="radio"
            tabIndex={checked ? 0 : -1}
            type="button"
          >
            {option.icon && <Icon name={option.icon} size={16} />}
            <span>{option.label}</span>
            {option.count !== undefined && <span className="c-segment-count">{option.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
