/*
 * Network addresses and emails in text a game wrote: the world log and kept
 * console replies replace them before anyone reads them back.
 */

// A match starts only where a run of name characters starts, so one long run is scanned once, not once
// per character. An address glued to the one before it ("a@b.c+d@e.f") keeps its second half.
export const EMAIL = /(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
export const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?\b/g;
// Hex groups joined by colons. A clock time has at most three groups, so an
// IPv6 address is told apart by a double colon or at least four colons.
export const IPV6_CANDIDATE = /[0-9A-Fa-f]{0,4}(?::[0-9A-Fa-f]{0,4}){2,7}/g;

export function isIpv6(candidate: string): boolean {
  const colons = candidate.split(":").length - 1;
  return candidate.includes("::") ? colons >= 2 && /[0-9A-Fa-f]/.test(candidate) : colons >= 4;
}

/** The text with every network address and email replaced; names and ids are kept. */
export function redactAddresses(text: string): string {
  return text.replaceAll(EMAIL, "<email>").replaceAll(IPV4, "<ip>")
    .replaceAll(IPV6_CANDIDATE, (candidate) => (isIpv6(candidate) ? "<ip>" : candidate));
}
