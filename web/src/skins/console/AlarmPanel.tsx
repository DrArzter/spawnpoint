import type { AlarmView } from "../../core/models";
import { ActionButton } from "./ui/ActionButton";
import { DetailList } from "./ui/DetailList";
import { intlLocale, t } from "../../i18n";

/** A phrase made a title: its first letter in capitals. */
export function asTitle(phrase: string): string {
  return phrase.charAt(0).toLocaleUpperCase(intlLocale()) + phrase.slice(1);
}

/**
 * An alarm notification opened in the inbox's drawer: the way back to the list, then what the alarm means, what to
 * do, and where in AWS to look. The state and its time come first, so a resolved alarm reads as one at once.
 */
export function AlarmDetail({ alarm }: Readonly<{ alarm: AlarmView }>) {
  return (
    <>
      <span className="c-inbox-back"><ActionButton action={alarm.back} size="sm" variant="ghost" /></span>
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
    </>
  );
}
