import type { BootModel } from "../../core/models";
import { cx } from "../../lib/cx";
import { Mark } from "./ui/Frame";
import { ProgressBar } from "./ui/ProgressBar";

/** Each step of the way in as done, now or next; one step when the model names none. */
export function bootSteps(model: BootModel): readonly ("done" | "now" | "next")[] {
  const steps = Math.max(1, model.steps ?? 1);
  const step = Math.min(Math.max(1, model.step ?? 1), steps);
  return Array.from({ length: steps }, (_, index) => (index + 1 < step ? "done" : index + 1 === step ? "now" : "next"));
}

// The console's first load: the mark, the title and the way in as steps. A
// step that is done is filled, the one in work carries the travelling bar
// (A11). The mark is put together once, on the first step (A25). The frame is
// not drawn yet; the first page renders with its own loading regions.
export function Boot({ model }: Readonly<{ model: BootModel }>) {
  const steps = bootSteps(model);
  const first = steps[0] === "now";
  return (
    <main aria-busy="true" aria-live="polite" className="c-boot" role="status">
      <section className={cx("c-boot-card", first && "c-boot-first")}>
        <Mark />
        <h1>{model.title}</h1>
        <span className="c-boot-steps">
          {steps.map((state, index) => state === "now"
            ? <ProgressBar className="c-boot-step" key={index} label={model.title} tone="accent" />
            : <span aria-hidden="true" className={cx("c-boot-step", state === "done" && "c-boot-step-done")} key={index} />)}
        </span>
      </section>
    </main>
  );
}
