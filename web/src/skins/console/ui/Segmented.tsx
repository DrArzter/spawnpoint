import { useLayoutEffect, useRef } from "react";

import { Icon, type IconName } from "../../../icons";
import { cx } from "../../../lib/cx";

export type SegmentOption<Value extends string> = Readonly<{ value: Value; label: string; count?: number; /** What the choice means, as its tooltip. */ hint?: string; /** An icon that shows the option (a Choice option, ADR-0115 amendment); a worded button still draws none. */ icon?: IconName }>;

/** How far a track scrolls so its chosen segment shows whole: 0 when it already does. */
export function scrollToShow(track: Readonly<{ scrollLeft: number; clientWidth: number }>, segment: Readonly<{ offsetLeft: number; offsetWidth: number }>): number {
  if (segment.offsetLeft < track.scrollLeft) return segment.offsetLeft - track.scrollLeft;
  const end = segment.offsetLeft + segment.offsetWidth - (track.scrollLeft + track.clientWidth);
  return end > 0 ? end : 0;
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
  useLayoutEffect(() => {
    const row = track.current;
    const chosen = row?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (!row || !chosen) return;
    const by = scrollToShow(row, chosen);
    if (by !== 0) row.scrollLeft += by;
  }, [value]);
  const move = (step: number) => {
    const at = options.findIndex((option) => option.value === value);
    const next = options[(at + step + options.length) % options.length];
    if (next) onChange(next.value);
  };
  return (
    <div aria-label={label} className={cx("c-segmented", className)} data-scroll="expected" ref={track} role="radiogroup">
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <button
            aria-checked={checked}
            className="c-segment"
            data-tip={option.hint}
            key={option.value}
            onClick={() => onChange(option.value)}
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
