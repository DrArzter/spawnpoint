import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";

const FIRST_FIELD = "input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not(:disabled), select:not(:disabled), textarea:not(:disabled)";

/**
 * Where a dialog opens, in order: its first field, the chosen option of a
 * choice, Cancel (the safe place in a confirmation), the first control of
 * its body, and last the close button in its head.
 */
export const FIRST_FOCUS = [
  `.c-dialog-body :is(${FIRST_FIELD})`,
  ".c-dialog-body [aria-checked=true]",
  "[data-cancel] button",
  ".c-dialog-body button",
  ":is(.c-dialog-head, .c-panel-head) button",
] as const;

export function firstFocus<T>(root: Readonly<{ querySelector: (selector: string) => T | null }>): T | null {
  for (const selector of FIRST_FOCUS) {
    const found = root.querySelector(selector);
    if (found) return found;
  }
  return null;
}

/**
 * Focus goes back to what opened the dialog without scrolling to it. iOS
 * does not focus a tapped button, so the opener can be the page title at the
 * top; scrolling to it would throw the page there on every close.
 */
export function restoreFocus(opener: Readonly<{ isConnected: boolean; focus: (options?: FocusOptions) => void }> | null) {
  if (opener?.isConnected) opener.focus({ preventScroll: true });
}

export type LayerKind = "dialog" | "panel";

/** What the surface on top asks of its kind's one `<dialog>`: its look, its name, and what Escape and a press do. */
export type Face = Readonly<{
  className: string;
  labelledBy: string;
  style?: CSSProperties;
  resizing?: boolean;
  leave: () => void;
  onPointerDown: (event: PointerEvent<HTMLDialogElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLDialogElement>) => void;
}>;

/** The surfaces of one kind, in the order they opened; the last one is drawn. */
export type Stack = readonly string[];

/** A surface that opens goes on top; one already in the stack keeps its place. */
export function raise(stack: Stack, id: string): Stack {
  return stack.includes(id) ? stack : [...stack, id];
}

/** A surface that closes leaves the stack; the one under it is drawn again. */
export function lower(stack: Stack, id: string): Stack {
  return stack.includes(id) ? stack.filter((each) => each !== id) : stack;
}

export function topOf(stack: Stack): string | null {
  return stack.at(-1) ?? null;
}

type Host = Readonly<{
  element: HTMLDialogElement | null;
  top: string | null;
  open: (id: string) => void;
  close: (id: string) => void;
  face: (id: string, face: Face) => void;
}>;

const Hosts = createContext<Readonly<Record<LayerKind, Host | null>> | null>(null);

/**
 * The host of a kind's surfaces once its dialog is in the page; null outside the console's frame and in a render
 * with no page (the server markup a contract test reads), where a surface draws its own dialog.
 */
export function useLayerHost(kind: LayerKind): Host | null {
  return useContext(Hosts)?.[kind] ?? null;
}

/**
 * One `<dialog>` for every surface of a kind (owner rule). A surface draws its
 * parts into it; one that replaces another in the same action only changes
 * what the dialog holds, so a drawer that opens the next one never closes and
 * opens again. The dialog closes when the last surface of its kind does.
 */
function useHost(): Readonly<{ host: Host; dialog: ReactNode }> {
  const [element, setElement] = useState<HTMLDialogElement | null>(null);
  const [stack, setStack] = useState<Stack>([]);
  const faces = useRef(new Map<string, Face>());
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const opener = useRef<HTMLElement | null>(null);
  const top = topOf(stack);
  const face = top === null ? undefined : faces.current.get(top);
  const topRef = useRef(top);
  topRef.current = top;
  // Read at the moment of the event: the surface on top hands in fresh handlers on every render.
  const live = () => (topRef.current === null ? undefined : faces.current.get(topRef.current));

  const open = useCallback((id: string) => setStack((current) => raise(current, id)), []);
  const close = useCallback((id: string) => {
    faces.current.delete(id);
    setStack((current) => lower(current, id));
  }, []);
  const setFace = useCallback((id: string, next: Face) => {
    const before = faces.current.get(id);
    faces.current.set(id, next);
    const same = before?.className === next.className && before.labelledBy === next.labelledBy && before.resizing === next.resizing && JSON.stringify(before.style) === JSON.stringify(next.style);
    if (!same) redraw();
  }, []);

  useEffect(() => {
    if (!element) return;
    const onCancel = (event: Event) => {
      event.preventDefault();
      live()?.leave();
    };
    element.addEventListener("cancel", onCancel);
    return () => element.removeEventListener("cancel", onCancel);
  }, [element]);

  // Opens with the first surface and closes with the last; a surface that takes another's place moves the focus only.
  useEffect(() => {
    if (!element) return;
    if (top !== null) {
      if (!element.open) {
        opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        element.showModal();
      }
      firstFocus<HTMLElement>(element)?.focus();
    } else if (element.open) {
      element.close();
      restoreFocus(opener.current);
      opener.current = null;
    }
  }, [element, top]);

  const host = useMemo<Host>(() => ({ element, top, open, close, face: setFace }), [element, top, open, close, setFace]);
  const dialog = (
    <dialog
      aria-labelledby={face?.labelledBy}
      className={face?.className}
      data-resizing={face?.resizing || undefined}
      onPointerDown={(event) => live()?.onPointerDown(event)}
      onPointerUp={(event) => live()?.onPointerUp(event)}
      ref={setElement}
      style={face?.style}
    />
  );
  return { host, dialog };
}

/** The console's layers: one dialog for centred dialogs and one for side panels, after everything they cover. */
export function Layers({ children }: Readonly<{ children: ReactNode }>) {
  const dialog = useHost();
  const panel = useHost();
  const hosts = useMemo(() => ({ dialog: dialog.host.element ? dialog.host : null, panel: panel.host.element ? panel.host : null }), [dialog.host, panel.host]);
  return (
    <Hosts.Provider value={hosts}>
      {children}
      {panel.dialog}
      {dialog.dialog}
    </Hosts.Provider>
  );
}
