import type { NotifyEvent } from "../topic.ts";

// The alert topic as notifications (ADR-0113). It carries CloudWatch alarms
// (JSON), Cost Anomaly Detection (JSON) and AWS Budgets (prose), and whatever
// is granted a statement on it later. An alert is never lost to its shape:
// anything unrecognised becomes `alarms.other` with its subject.

const tryJson = (raw: string): Record<string, unknown> | null => {
  try {
    const value = JSON.parse(raw);
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

const clip = (text: string, max = 200): string => (text.length > max ? `${text.slice(0, max)}…` : text);

export function alertNotification(subject: string | null, message: string, eventId: string, at: string): NotifyEvent {
  const parsed = tryJson(message);
  const base = { eventId, at, link: null };
  if (parsed && typeof parsed.AlarmName === "string" && typeof parsed.NewStateValue === "string") {
    return { ...base, topic: "alarms.state_changed", args: { alarm: clip(parsed.AlarmName), state: clip(parsed.NewStateValue, 20) } };
  }
  if (parsed && (parsed.anomalyDetailsLink !== undefined || parsed.impact !== undefined)) {
    const impact = parsed.impact as Record<string, unknown> | undefined;
    const total = impact && typeof impact.totalImpact === "number" ? impact.totalImpact.toFixed(2) : null;
    return { ...base, topic: "costs.anomaly", args: total === null ? {} : { impact: total } };
  }
  const named = clip((subject ?? "").trim() || "Alert");
  if (/budget/i.test(named)) return { ...base, topic: "costs.budget", args: { subject: named } };
  return { ...base, topic: "alarms.other", args: { subject: named } };
}
