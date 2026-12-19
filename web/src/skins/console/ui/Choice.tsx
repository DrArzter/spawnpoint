import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

import { hideLayer, showLayer, useLightDismiss } from "../../../components/ui/layer";
import { Icon, type IconName } from "../../../icons";
import { cx } from "../../../lib/cx";
import { positionPopover } from "../../../lib/placement";
import { menuStep } from "./Menu";
import { Segmented } from "./Segmented";
import { t } from "../../../i18n";

/** One option of a set: its words, and an icon or a small preview (its colours) that shows what it is. */
export type ChoiceOption<Value extends string> = Readonly<{
  value: Value;
  label: string;
  icon?: IconName;
  /** A palette's id: the option shows that palette's ground, surface and accent in the theme in use (tokens.css). */
  palette?: string;
  /** The theme a tile's preview is drawn in; `system` draws light and dark side by side. Without it, the theme in use. */
  theme?: "light" | "dark" | "system";
  /** The id of the Action that choosing it runs, as the option's data-action (the skin contract). */
  action?: string;
  /** Refused: it says why (`hint`) and cannot be chosen. */
  disabled?: boolean;
  /** Why a refused option cannot be chosen, or what an option means, as its tooltip. */
  hint?: string;
}>;

export type ChoiceKind = "segmented" | "list" | "filter" | "tiles";

/** The longest word a segment holds before the set needs a list. */
const SHORT = 12;

/**
 * Which control a set of options gets, by its size: up to 4 short options a
 * segmented row; more than 4, a longer word, or a set that can grow a list;
 * from 8 options a list with a field that filters it.
 */
export function choiceKind(options: readonly Readonly<{ label: string }>[], grows: boolean): ChoiceKind {
  if (options.length >= 8) return "filter";
  if (grows || options.length > 4 || options.some((option) => option.label.length > SHORT)) return "list";
  return "segmented";
}

/** The options a filter shows: those whose words hold the query, in their order. */
export function choiceMatches<Option extends Readonly<{ label: string }>>(options: readonly Option[], query: string): readonly Option[] {
  const needle = query.trim().toLocaleLowerCase();
  return needle === "" ? options : options.filter((option) => option.label.toLocaleLowerCase().includes(needle));
}

/**
 * Pick one of a set (Theme, Language, Palette): one primitive whose variant
 * follows the set's size (choiceKind). `grows` marks a set that will get more
 * options (languages), so it is a list from its first option. `tiles` is for a
 * choice of how the console looks: every option stands open as a tile with a
 * small drawing of the console in that option's paint, so a person compares
 * them before choosing; each option names its `palette`.
 */
export function Choice<Value extends string>({ name, label, options, value, onChange, grows = false, tiles = false }: Readonly<{
  /** A stable name for the set (`data-choice`), so a test or the gate can find it. */
  name: string;
  label: string;
  options: readonly ChoiceOption<Value>[];
  value: Value;
  onChange: (value: Value) => void;
  grows?: boolean;
  tiles?: boolean;
}>) {
  if (tiles) return <ChoiceTiles label={label} name={name} onChange={onChange} options={options} value={value} />;
  const kind = choiceKind(options, grows);
  if (kind === "segmented") return <span className="c-choice" data-choice={name}><Segmented label={label} onChange={onChange} options={options} value={value} /></span>;
  return <ChoiceList filter={kind === "filter"} label={label} name={name} onChange={onChange} options={options} value={value} />;
}

function Swatch({ palette }: Readonly<{ palette: string }>) {
  return <span aria-hidden="true" className="c-choice-swatch c-choice-preview" data-palette={palette}><i /><i /><i /></span>;
}

/** The console in small, in one palette and theme: the bar, the rail, a card with its lines and the accent. */
function Mini({ palette, theme }: Readonly<{ palette: string; theme?: "light" | "dark" }>) {
  return (
    <span className="c-choice-mini c-choice-preview" data-palette={palette} data-theme={theme}>
      <i className="c-choice-mini-bar" />
      <i className="c-choice-mini-rail" />
      <span className="c-choice-mini-card"><i /><i /><i /><i /></span>
    </span>
  );
}

/** The step of a radio group's arrow key: the next option that can be chosen, round the ends. */
export function tileStep<Value extends string>(options: readonly ChoiceOption<Value>[], value: Value, step: 1 | -1): Value | null {
  const at = options.findIndex((option) => option.value === value);
  for (let offset = 1; offset < options.length; offset += 1) {
    const next = options[(at + step * offset + options.length * options.length) % options.length];
    if (next && !next.disabled) return next.value;
  }
  return null;
}

/** The tiles variant: a radio group whose every option is a preview with its name under it. */
function ChoiceTiles<Value extends string>({ name, label, options, value, onChange }: Readonly<{
  name: string;
  label: string;
  options: readonly ChoiceOption<Value>[];
  value: Value;
  onChange: (value: Value) => void;
}>) {
  const group = useRef<HTMLDivElement>(null);
  const move = (step: 1 | -1) => {
    const next = tileStep(options, value, step);
    if (next === null) return;
    onChange(next);
    // Focus follows the choice, as in any radio group.
    group.current?.querySelector<HTMLElement>(`[data-value="${CSS.escape(next)}"]`)?.focus();
  };
  return (
    <div aria-label={label} className="c-choice-tiles" data-choice={name} ref={group} role="radiogroup">
      {options.map((option) => {
        const checked = option.value === value;
        const refused = option.disabled === true && !checked;
        return (
          <button
            aria-checked={checked}
            aria-disabled={refused || undefined}
            className="c-choice-tile"
            data-action={option.action}
            data-tip={option.hint}
            data-value={option.value}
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
            <span aria-hidden="true" className="c-choice-tile-view">
              {option.theme === "system"
                ? <><Mini palette={option.palette ?? ""} theme="light" /><Mini palette={option.palette ?? ""} theme="dark" /></>
                : <Mini palette={option.palette ?? ""} theme={option.theme} />}
            </span>
            <span className="c-choice-tile-name">
              {option.icon && <Icon name={option.icon} size={16} />}
              <span className="c-choice-text">{option.label}</span>
              {checked && <Icon className="c-choice-tile-check" name="check" size={16} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function OptionFace({ option }: Readonly<{ option: ChoiceOption<string> }>) {
  return (
    <>
      {option.palette && <Swatch palette={option.palette} />}
      {option.icon && <Icon name={option.icon} size={16} />}
      <span className="c-choice-text">{option.label}</span>
    </>
  );
}

/** The list variant: a trigger that shows the chosen option, and a listbox in the top layer under it. */
function ChoiceList<Value extends string>({ name, label, options, value, onChange, filter }: Readonly<{
  name: string;
  label: string;
  options: readonly ChoiceOption<Value>[];
  value: Value;
  onChange: (value: Value) => void;
  filter: boolean;
}>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = useId();
  const shown = filter ? choiceMatches(options, query) : options;
  const chosen = options.find((option) => option.value === value);

  useLayoutEffect(() => {
    const element = pop.current;
    const anchor = trigger.current;
    if (!element) return;
    if (!open || !anchor) {
      hideLayer(element);
      return;
    }
    showLayer(element);
    // Lined up with the trigger's end edge, where a setting's control stands.
    positionPopover(element, anchor, "bottom", "end");
    setActive(Math.max(0, options.findIndex((option) => option.value === value)));
    element.querySelector<HTMLElement>(filter ? "input" : "[role=listbox]")?.focus();
  }, [open]);

  const close = () => { setOpen(false); setQuery(""); trigger.current?.focus(); };
  useLightDismiss(open, [pop, trigger], () => { setOpen(false); setQuery(""); });
  const pick = (next: Value) => { onChange(next); close(); };
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive((at) => menuStep(Math.min(at, shown.length - 1), shown.length, event.key === "ArrowDown" ? 1 : -1));
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      setActive(event.key === "Home" ? 0 : shown.length - 1);
    } else if (event.key === "Enter" || (event.key === " " && !filter)) {
      event.preventDefault();
      const option = shown[active];
      if (option) pick(option.value);
    } else if (event.key === "Escape") {
      // Escape closes the list, not the page or a panel under it.
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "Tab") {
      setOpen(false);
      setQuery("");
    }
  };
  const optionId = (index: number) => `${id}-o${index}`;
  const [labelId, valueId] = [`${id}-label`, `${id}-value`];

  return (
    <span className="c-choice" data-choice={name}>
      <button
        aria-controls={`${id}-list`}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-labelledby={[labelId, valueId].join(" ")}
        className="c-choice-trigger"
        onClick={() => setOpen((now) => !now)}
        ref={trigger}
        type="button"
      >
        <span className="c-sr" id={labelId}>{label}</span>
        <span className="c-choice-face" id={valueId}>{chosen && <OptionFace option={chosen} />}</span>
        <Icon name="expand_more" size={16} />
      </button>
      <div className="c-choice-pop c-popover" data-layer="menu" data-tip-side="left" onKeyDown={onKey /* NOSONAR keys from the filter and the listbox inside, handled once */} popover="manual" ref={pop}>
        {filter && (
          <input
            aria-activedescendant={shown.length > 0 ? optionId(active) : undefined}
            aria-controls={`${id}-list`}
            aria-label={t("ui.filter")}
            className="c-choice-filter"
            onChange={(event) => { setQuery(event.target.value); setActive(0); }}
            role="combobox"
            aria-expanded={open}
            type="search"
            value={query}
          />
        )}
        <div aria-activedescendant={!filter && shown.length > 0 ? optionId(active) : undefined} aria-label={label} className="c-choice-list" id={`${id}-list`} role="listbox" tabIndex={filter ? -1 : 0}>
          {shown.map((option, index) => (
            <div
              aria-disabled={(option.disabled === true && option.value !== value) || undefined}
              aria-selected={option.value === value}
              className={cx("c-choice-option", index === active && "c-choice-active")}
              data-action={option.action}
              id={optionId(index)}
              key={option.value}
              onClick={() => { if (!option.disabled || option.value === value) pick(option.value); }}
              // Focus stays on the list (aria-activedescendant); a focused option still picks itself.
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                event.stopPropagation();
                if (!option.disabled || option.value === value) pick(option.value);
              }}
              onPointerMove={() => setActive(index)}
              role="option"
              tabIndex={-1}
              data-tip={option.hint}
            >
              <OptionFace option={option} />
              {option.value === value && <Icon name="check" size={16} />}
            </div>
          ))}
          {shown.length === 0 && <div className="c-choice-none">{t("common.noMatches")}</div>}
        </div>
      </div>
    </span>
  );
}
