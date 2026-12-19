import type { SourceView } from "../../../core/preset-source";
import { valueTip } from "../../../components/ui/Tooltip";

/**
 * Where a preset's files come from: the repository (or the console) and the
 * revision, short, in mono, with the full reference in the title. `bare`
 * drops a GitHub repository's name ("@abc1234") where the row already names
 * the preset. A GitHub source is a link to its commit, cut with an ellipsis
 * when its cell is narrow, unless `link` is off (a row that is a link itself).
 */
export function SourceRef({ source, bare = false, link = true }: Readonly<{ source: SourceView; bare?: boolean; link?: boolean }>) {
  const text = `${bare && source.kind === "github-snapshot" ? "" : source.name}@${source.short}`;
  return link && source.href
    ? <a className="c-mono c-source" href={source.href} rel="noreferrer" target="_blank" data-tip={source.title}>{text}</a>
    : <span className="c-mono c-faint c-source" {...valueTip(source.title)}>{text}</span>;
}
