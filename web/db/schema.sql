-- Ascend web. Safe to run again: node --env-file=.env.local scripts/migrate.mjs
-- Sign-in accounts live in the neon_auth schema, managed by Neon. Everything below is keyed by that user id.

create table if not exists jobs (
  id            text primary key,              -- greenhouse:stripe:12345
  ats           text not null,
  board         text not null,
  ats_job_id    text not null,
  company       text not null,
  domain        text not null,
  title         text not null,
  location      text not null default '',
  url           text not null,
  apply_url     text not null,
  description   text not null default '',
  pay_min       integer,
  pay_max       integer,
  pay_currency  text,
  countries     text[] not null default '{}',
  remote        boolean not null default false,
  worldwide     boolean not null default false,
  roles         text[] not null default '{}',
  level         text not null,
  skills        text[] not null default '{}',
  posted_at     timestamptz,
  content_hash  text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  closed_at     timestamptz
);
create index if not exists jobs_open on jobs (coalesce(posted_at, first_seen_at) desc) where closed_at is null;
create index if not exists jobs_board on jobs (ats, board);

create table if not exists scans (
  id            bigint generated always as identity primary key,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  boards_ok     integer not null default 0,
  boards_failed text[] not null default '{}',
  jobs_seen     integer not null default 0,
  jobs_new      integer not null default 0,
  jobs_closed   integer not null default 0
);

create table if not exists profiles (
  user_id     text primary key,
  facts       jsonb not null default '{}',     -- answers you gave about yourself
  search      jsonb not null default '{}',     -- roles, levels and places you want
  skills      text[] not null default '{}',
  resume_name text,
  resume_text text,
  is_owner    boolean not null default false,
  ready_at    timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists applications (
  user_id    text not null references profiles (user_id) on delete cascade,
  job_id     text not null,
  stage      text not null check (stage in ('saved', 'applied', 'interview', 'offer', 'closed', 'hidden')),
  company    text not null,                    -- copied, so your list survives a job being taken down
  domain     text not null,
  title      text not null,
  url        text not null,
  note       text not null default '',
  answers    jsonb not null default '{}',
  applied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, job_id)
);

create table if not exists saved_answers (
  user_id    text not null references profiles (user_id) on delete cascade,
  qkey       text not null,
  question   text not null,
  answer     text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, qkey)
);

-- A one-time link that gives a new account a profile that is already filled in. Only the hash of the link is stored.
create table if not exists invites (
  token_hash text primary key,
  facts      jsonb not null default '{}',
  search     jsonb not null default '{}',
  skills     text[] not null default '{}',
  is_owner   boolean not null default false,
  expires_at timestamptz not null,
  claimed_by text,
  claimed_at timestamptz
);
