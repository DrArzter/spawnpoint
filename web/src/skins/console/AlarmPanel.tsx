import type { AlarmView } from "../../core/models";
import { DetailList } from "./ui/DetailList";
import { SidePanel } from "./ui/SidePanel";
import { intlLocale, t } from "../../i18n";

/** A phrase made a title: its first letter in capitals. */
export function asTitle(phrase: string): string {
  return phrase.charAt(0).toLocaleUpperCase(intlLocale()) + phrase.slice(1);
}

/**
 * An alarm notification opened: what the alarm means, what to do, and where in AWS to look. The state and its time
 * come first, so a resolved alarm reads as one at once.
 */
export function AlarmPanel({ alarm }: Readonly<{ alarm: AlarmView }>) {
  return (
    <SidePanel cancel={alarm.close} title={asTitle(alarm.problem)}>
      <DetailList
        columns="two"
        details={[
          { label: t("alarm.state"), value: { type: "status", status: alarm.status }, hintTime: alarm.at },
          { key: "meaning", label: t("alarm.meaning"), value: { type: "text", text: alarm.meaning, wrap: true } },
          { key: "steps", label: t("alarm.steps"), value: { type: "text", text: alarm.steps, wrap: true } },
          ...(alarm.where === null ? [] : [{ key: "where" as const, label: t("alarm.where"), value: { type: "text" as const, text: alarm.where, mono: true, wrap: true }, copy: alarm.where }]),
          { key: "alarm", label: t("alarm.awsName"), value: { type: "text", text: alarm.name, mono: true, wrap: true }, copy: alarm.name },
        ]}
        label={t("alarm.meaning")}
        spans={{ meaning: "full", steps: "full", where: "full", alarm: "full" }}
      />
    </SidePanel>
  );
}
