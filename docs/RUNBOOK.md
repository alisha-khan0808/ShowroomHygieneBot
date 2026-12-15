# Operations runbook

## Scheduler

All time-based work (occurrence generation, reservation expiry, reminders, escalations, the 20:30 report,
evidence deletion, storage reconciliation) runs in `tick()`. A tick is triggered by calling:

```
POST {APP_URL}/api/internal/jobs     Authorization: Bearer $CRON_SECRET
```

once a minute. Use Supabase `pg_cron` + `pg_net` (see `supabase/migrations/0003_cron.sql.example`) or any
external cron. Vercel Hobby cron runs only daily, so it is not enough on its own. Every step is idempotent:
missed minutes catch up on the next tick, and overlapping ticks are safe.

The webhook also runs the worker after each inbound message (`after()`), so replies do not wait for cron.

## Operator alerts

Check `operator_alerts` (where `resolved_at is null`) daily:

| kind                | Meaning / action |
|---------------------|------------------|
| `delivery_failure`  | Permanent WhatsApp send failure (number not on WhatsApp, template missing). Fix the template or contact the user. |
| `ambiguous_send`    | A send may or may not have reached Meta. It is not resent automatically. Check the user's chat, then resend if needed. |
| `deletion_overdue`  | Evidence is more than 10 min past its 360 h expiry and storage deletion keeps failing. Access is already blocked. Fix storage credentials; deletion retries every tick. |
| `storage_reconcile` | Daily reconciliation found orphan objects (removed) or missing objects. |
| `tick_failure`      | A scheduler step threw. See logs and fix; the step retries next minute. |
| `job_exhausted`     | A background job exhausted its retries. Inspect `jobs` where `state = 'dead'`. |

## Common tasks

* **Rotate a branch QR:** owner sends `rotate qr <branch>`; the old code stops working immediately.
* **Remove an employee:** owner sends `remove employee <name>`; reservations and open camera links are revoked.
* **AI outage:** verification retries with backoff (5 attempts), then sends the photo to owner review.
  No action is needed unless the outage is long.
* **Re-send the daily report:** delete the `report_snapshots` row for the day (`kind = 'daily'`) and call the jobs endpoint.

## Migrations and rollback

`npm run db:migrate` applies `supabase/migrations/*.sql` in order and records each one in `schema_migrations`.
Migrations are forward-only. To roll back:

1. Redeploy the previous Vercel deployment (Deployments → Promote).
2. If a migration must be undone, restore the database from Supabase point-in-time recovery to just before
   the migration, or apply a new compensating migration. Never edit an applied migration file.

## Data retention

* Evidence photos (originals and rejected attempts) are deleted 360 h after upload. Hashes and exact
  coordinates are scrubbed at the same time. Task history and audit records are kept.
* Evidence links are valid for 15 min and are re-checked on every view.
