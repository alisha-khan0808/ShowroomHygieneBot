# WhatsApp message templates

WhatsApp only allows free-form messages within 24 hours of the user's last message. Outside that window the
outbound worker (`src/jobs/outbound.ts`) sends the same content through an approved **utility** template, with
the whole message flattened into a single body parameter `{{1}}`.

Register these in Meta Business Manager → WhatsApp → Message templates, in each language below, before launch.

| Message kind    | Template name           | Body                                   |
|-----------------|-------------------------|----------------------------------------|
| `checklist`     | `hygiene_checklist`     | `Today's hygiene checklist: {{1}}`     |
| `reminder`      | `hygiene_reminder`      | `Hygiene task reminder: {{1}}`         |
| `approval`      | `hygiene_approval`      | `Registration update: {{1}}`           |
| `escalation`    | `hygiene_escalation`    | `Overdue hygiene tasks: {{1}}`         |
| `daily_summary` | `hygiene_daily_summary` | `Daily hygiene report: {{1}}`          |
| `result`        | `hygiene_result`        | `Photo check result: {{1}}`            |

Translate the fixed prefix for each language.

| App language | Template language code |
|--------------|------------------------|
| English      | `en`                   |
| Hindi        | `hi`                   |
| Hinglish     | `en_IN` (Meta has no Hinglish locale, so write the en_IN copy in Hinglish) |
| Marathi      | `mr`                   |

Message kinds not listed here (for example `reply` or onboarding prompts) are only sent inside the 24-hour window.
If a template is missing or rejected, the send fails permanently and raises an operator alert (`delivery_failure`).
