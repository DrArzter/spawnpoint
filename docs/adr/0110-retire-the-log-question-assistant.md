# ADR-0110 — Retire the log-question assistant

- Status: Accepted
- Date: 2026-12-03
- Milestone: M6
- Relates: [ADR-0094](0094-read-a-world-log-and-ask-a-model-about-it.md), [ADR-0096](0096-the-assistant-reads-as-the-owner-and-proposes-writes.md),
  [ADR-0107](0107-feature-flags-in-parameter-store.md)
- Retires: the "assistant", "Limits" and "Off by default" parts of ADR-0094, as they apply to log questions

## Context

ADR-0094 gave the Owner two things: a redacted read of a world's log, and a question to a model about that log. The panel
no longer asks the question (PR #346). The Owner's conversations (ADR-0096) read the log through the `read_world_log`
tool and answer in the chat, so the one-shot question is a second path to the same model with no caller.

## Decision

- The routes `POST /games/{gameId}/worlds/{worldId}/assistant` and `GET /games/{gameId}/worlds/{worldId}/assistant/{answerId}`
  are removed, with their handler, their answer records (`ASSISTANT#<world>`), the log prompt and the log job of the worker.
  The error codes `log_not_ready` and `unknown_assistant_answer` go with them.
- Kept, because ADR-0096 uses them: the worker Lambda `spawnpoint-assistant` and its IAM, Bedrock access and settings;
  the `assistant` capability and its switch (`ASSISTANT_ENABLED`), now named by the conversations route; the reserved
  `assistant.use` permission; the daily count and the monthly spend, which the chat shares; and the model choices.
- The log read, its redaction and `log.read` stay (ADR-0094): the panel's world log and the `read_world_log` tool use them.
- Answer records have a seven-day expiry, so DynamoDB removes the last of them without a migration.
- The deploy deletes two API Gateway routes. They are on the access API's `destroy-allowed.txt` for that one deployment.

## Consequences

- One path to the model remains, and its limits are one set.
- A client that still calls the two routes gets 404.
