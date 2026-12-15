-- Zyvilo showroom hygiene bot: initial schema (PRD v1.0 §9 "Minimum data model").
-- All timestamps are timestamptz (stored UTC). Local dates (service_date) are business-local.

-- ---------------------------------------------------------------------------
-- Business & branches
-- ---------------------------------------------------------------------------
create table business_settings (
  id                    int primary key default 1 check (id = 1),
  name                  text not null,
  timezone              text not null default 'Asia/Kolkata',
  report_time           text not null default '20:30',          -- local HH:MM
  notice_version        text not null default '2026-12-v1',
  reservation_minutes   int  not null default 15,
  capture_minutes       int  not null default 5,
  invitation_hours      int  not null default 24,
  review_threshold      int  not null default 3,
  history_months        int  not null default 12,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create table branches (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  address          text,
  lat              double precision not null,
  lng              double precision not null,
  radius_m         int not null default 100 check (radius_m > 0),
  max_accuracy_m   int not null default 50 check (max_accuracy_m > 0),
  opening_days     int[] not null default '{1,2,3,4,5,6,7}',   -- ISO weekday 1=Mon..7=Sun
  holidays         text[] not null default '{}',               -- ISO dates YYYY-MM-DD
  active           boolean not null default true,
  active_since     timestamptz not null default now(),
  deactivated_at   timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index branches_name_uq on branches (lower(name));

-- ---------------------------------------------------------------------------
-- Users, memberships, onboarding
-- ---------------------------------------------------------------------------
create table users (
  id                  uuid primary key default gen_random_uuid(),
  wa_id               text not null unique,                    -- E.164 digits, no '+'
  name                text,
  role                text not null check (role in ('owner','employee')),
  language            text check (language in ('en','hi','hinglish','mr')),
  status              text not null default 'pending' check (status in ('pending','active','inactive','declined')),
  notice_version      text,
  notice_accepted_at  timestamptz,
  opted_out           boolean not null default false,
  messaging_opt_in_at timestamptz,
  last_inbound_at     timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table memberships (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references users(id),
  branch_id       uuid not null references branches(id),
  responsibility  text,
  status          text not null check (status in ('pending_approval','active','ended','rejected')),
  source          text not null check (source in ('invitation','branch_qr','transfer','setup')),
  effective_from  timestamptz,
  effective_to    timestamptz,
  created_at      timestamptz not null default now()
);
-- v1: one active branch per employee number.
create unique index memberships_one_active on memberships (user_id) where status = 'active';
create unique index memberships_one_pending on memberships (user_id) where status = 'pending_approval';

create table invitations (
  id              uuid primary key default gen_random_uuid(),
  token_digest    text not null unique,
  branch_id       uuid not null references branches(id),
  intended_wa_id  text not null,
  name            text not null,
  responsibility  text,
  created_by      uuid not null references users(id),
  expires_at      timestamptz not null,
  consumed_at     timestamptz,
  consumed_by     uuid references users(id),
  revoked_at      timestamptz,
  created_at      timestamptz not null default now()
);

create table branch_codes (
  id           uuid primary key default gen_random_uuid(),
  branch_id    uuid not null references branches(id),
  code_digest  text not null unique,
  created_at   timestamptz not null default now(),
  revoked_at   timestamptz
);
create unique index branch_codes_one_live on branch_codes (branch_id) where revoked_at is null;

-- ---------------------------------------------------------------------------
-- Task definitions, schedules, occurrences
-- ---------------------------------------------------------------------------
create table task_definitions (
  id             uuid primary key default gen_random_uuid(),
  title          text not null,
  instructions   text not null default '',
  expected_area  text not null,
  criteria       jsonb not null default '[]',
  privacy_note   text,
  urgent         boolean not null default false,
  version        int not null default 1,
  status         text not null default 'active' check (status in ('active','paused','archived')),
  paused_from    date,
  paused_until   date,
  created_by     uuid references users(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  archived_at    timestamptz
);

create table task_definition_branches (
  definition_id  uuid not null references task_definitions(id),
  branch_id      uuid not null references branches(id),
  primary key (definition_id, branch_id)
);

create table schedules (
  id             uuid primary key default gen_random_uuid(),
  definition_id  uuid not null references task_definitions(id),
  kind           text not null check (kind in ('once','daily','weekly','monthly')),
  slots          jsonb not null,                  -- [{"release":"08:00","due":"10:00"}, ...] local times
  weekdays       int[],                           -- weekly: ISO weekdays
  month_days     int[],                           -- monthly: day of month
  once_date      date,                            -- once / urgent
  start_date     date,
  end_date       date,
  skip_closed    boolean not null default true,
  active         boolean not null default true,
  created_at     timestamptz not null default now()
);

create table occurrences (
  id                      uuid primary key default gen_random_uuid(),
  branch_id               uuid not null references branches(id),
  definition_id           uuid not null references task_definitions(id),
  schedule_id             uuid not null references schedules(id),
  slot_key                text not null,
  service_date            date not null,
  -- definition snapshot
  title                   text not null,
  instructions            text not null,
  expected_area           text not null,
  criteria                jsonb not null,
  privacy_note            text,
  definition_version      int not null,
  -- timing
  release_at              timestamptz not null,
  original_due_at         timestamptz not null,
  due_at                  timestamptz not null,
  deadline_rev            int not null default 0,
  -- state
  state                   text not null default 'pending'
                          check (state in ('pending','reserved','verifying','retake_required','needs_review','completed','cancelled')),
  revision                int not null default 0,
  reserved_by             uuid references users(id),
  reservation_expires_at  timestamptz,
  release_state           text check (release_state in ('pending','retake_required')),
  retake_reason           text,
  unsuccessful_attempts   int not null default 0,
  accepted_submission_id  uuid,
  completed_at            timestamptz,
  completed_late          boolean,
  manual_approval         boolean not null default false,
  -- notifications
  release_notified_at     timestamptz,
  reminder_rev            int not null default -1,
  reminder_stage          int not null default 0,
  escalated_rev           int,
  cancelled_at            timestamptz,
  cancel_reason           text,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (branch_id, schedule_id, slot_key)
);
create index occurrences_branch_date on occurrences (branch_id, service_date);
create index occurrences_open on occurrences (state, due_at) where state not in ('completed','cancelled');

create table occurrence_events (
  id             bigint generated always as identity primary key,
  occurrence_id  uuid not null references occurrences(id),
  actor_user_id  uuid references users(id),
  action         text not null,
  reason         text,
  details        jsonb not null default '{}',
  created_at     timestamptz not null default now()
);
create index occurrence_events_occ on occurrence_events (occurrence_id);

-- ---------------------------------------------------------------------------
-- Capture, submissions, evidence, verification
-- ---------------------------------------------------------------------------
create table capture_sessions (
  id                uuid primary key default gen_random_uuid(),
  token_digest      text not null unique,
  occurrence_id     uuid not null references occurrences(id),
  user_id           uuid not null references users(id),
  branch_id         uuid not null references branches(id),
  expires_at        timestamptz not null,
  consumed_at       timestamptz,
  revoked_at        timestamptz,
  location_retries  int not null default 0,
  created_at        timestamptz not null default now()
);

create table submissions (
  id                  uuid primary key default gen_random_uuid(),
  occurrence_id       uuid not null references occurrences(id),
  capture_session_id  uuid not null references capture_sessions(id),
  submitter_id        uuid not null references users(id),
  branch_id           uuid not null references branches(id),
  request_id          text not null unique,
  receipt_at          timestamptz not null,
  status              text not null default 'verifying'
                      check (status in ('verifying','accepted','approved_manual','retake_required','needs_review','superseded')),
  late                boolean,
  decision_reason     text,
  review_reason       text,
  reviewed_by         uuid references users(id),
  reviewed_at         timestamptz,
  review_note         text,
  created_at          timestamptz not null default now()
);
create index submissions_occ on submissions (occurrence_id);
alter table occurrences add constraint occurrences_accepted_fk
  foreign key (accepted_submission_id) references submissions(id);
-- One accepted result per occurrence at a time.
create unique index submissions_one_accepted on submissions (occurrence_id) where status in ('accepted','approved_manual');

create table evidence (
  id                 uuid primary key default gen_random_uuid(),
  submission_id      uuid not null unique references submissions(id),
  occurrence_id      uuid not null references occurrences(id),
  object_key         text not null,
  content_type       text not null,
  bytes              int not null,
  width              int not null,
  height             int not null,
  sha256             text,
  dhash              text,
  lat                double precision,
  lng                double precision,
  accuracy_m         double precision,
  fix_at             timestamptz,
  distance_m         double precision,
  expires_at         timestamptz not null,
  deleted_at         timestamptz,
  delete_attempts    int not null default 0,
  last_delete_error  text,
  created_at         timestamptz not null default now()
);
create index evidence_expiry on evidence (expires_at) where deleted_at is null;
create index evidence_sha on evidence (sha256) where sha256 is not null;

create table verification_results (
  id               uuid primary key default gen_random_uuid(),
  submission_id    uuid not null unique references submissions(id),
  time_check       text,
  location_check   text,
  reuse_check      text,
  reuse_ref        uuid,
  area             text,
  quality          text,
  cleanliness      text,
  observations     jsonb,
  suggested_action text,
  model            text,
  ai_attempts      int not null default 0,
  outcome          text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table evidence_grants (
  id            uuid primary key default gen_random_uuid(),
  token_digest  text not null unique,
  evidence_id   uuid not null references evidence(id),
  owner_id      uuid not null references users(id),
  expires_at    timestamptz not null,
  view_count    int not null default 0,
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Messaging, conversations, confirmations
-- ---------------------------------------------------------------------------
create table inbound_events (
  id            uuid primary key default gen_random_uuid(),
  provider_key  text not null unique,
  wa_from       text not null,
  kind          text not null,
  payload       jsonb,
  received_at   timestamptz not null default now(),
  processed_at  timestamptz,
  status        text not null default 'received' check (status in ('received','processed','failed'))
);

create table conversations (
  user_id     uuid primary key references users(id),
  step        text not null,
  data        jsonb not null default '{}',
  expires_at  timestamptz not null,
  updated_at  timestamptz not null default now()
);

create table confirmations (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id),
  operation    text not null,
  params       jsonb not null,
  summary      text not null,
  nonce        text not null,
  status       text not null default 'pending' check (status in ('pending','executed','cancelled','expired','failed')),
  expires_at   timestamptz not null,
  executed_at  timestamptz,
  result       jsonb,
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Durable jobs & outbound queue
-- ---------------------------------------------------------------------------
create table jobs (
  id            bigint generated always as identity primary key,
  type          text not null,
  payload       jsonb not null default '{}',
  unique_key    text unique,
  run_at        timestamptz not null default now(),
  state         text not null default 'queued' check (state in ('queued','running','done','dead')),
  attempts      int not null default 0,
  max_attempts  int not null default 5,
  lease_until   timestamptz,
  last_error    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index jobs_due on jobs (run_at) where state in ('queued','running');

create table outbound_messages (
  id                   uuid primary key default gen_random_uuid(),
  logical_key          text not null unique,
  user_id              uuid references users(id),
  wa_id                text not null,
  kind                 text not null,
  payload              jsonb not null,
  due_at               timestamptz not null default now(),
  state                text not null default 'queued'
                       check (state in ('queued','sending','sent','delivered','read','failed','ambiguous','skipped')),
  attempts             int not null default 0,
  lease_until          timestamptz,
  provider_message_id  text unique,
  last_error           text,
  sent_at              timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index outbound_due on outbound_messages (due_at) where state in ('queued','sending');

-- ---------------------------------------------------------------------------
-- Reports, audit, operations
-- ---------------------------------------------------------------------------
create table report_snapshots (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null default 'daily',
  service_date  date not null,
  cutoff_at     timestamptz not null,
  counts        jsonb not null,
  text          text not null,
  sent_at       timestamptz,
  created_at    timestamptz not null default now(),
  unique (kind, service_date)
);

create table audit_events (
  id             bigint generated always as identity primary key,
  actor_user_id  uuid references users(id),
  action         text not null,
  entity         text,
  entity_id      text,
  reason         text,
  details        jsonb not null default '{}',
  created_at     timestamptz not null default now()
);
create index audit_events_action on audit_events (action, created_at);

create table operator_alerts (
  id           bigint generated always as identity primary key,
  key          text not null unique,
  kind         text not null,
  message      text not null,
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz
);
