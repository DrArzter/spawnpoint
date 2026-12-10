import type { ReactNode } from "react";

/**
 * A text and, after it, one dense mark that qualifies it: an unverified account, a world whose preset was removed.
 * The text is cut first; the mark always shows, one gap from the text.
 */
export function MarkedText({ text, mark }: Readonly<{ text: string; mark: ReactNode }>) {
  return (
    <span className="c-marked">
      <span className="c-marked-text" data-cut={text}>{text}</span>
      {mark}
    </span>
  );
}
