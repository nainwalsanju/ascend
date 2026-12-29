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

-- ------------------------------------------------------------------ hiring

-- A company that posts its own jobs here. Its jobs go public only after the owner of the site approves it.
create table if not exists companies (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  website     text not null,                   -- host only: example.com
  city        text not null default '',
  country     text not null default '',
  about       text not null default '',
  logo        bytea,                           -- PNG, at most 60 KB
  status      text not null default 'waiting' check (status in ('waiting', 'approved', 'blocked')),
  same_domain boolean not null default false,  -- the person signed up with an address at this website
  plan        text not null default 'free',
  plan_until  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists company_people (
  user_id    text primary key,                 -- one company per account
  company_id uuid not null references companies (id) on delete cascade,
  email      text not null,
  created_at timestamptz not null default now()
);
create index if not exists company_people_company on company_people (company_id);

-- Jobs posted on Ascend live in the same list as the ones read from job boards. These columns are only used by them.
alter table jobs add column if not exists company_id uuid references companies (id) on delete cascade;
alter table jobs add column if not exists live boolean not null default true;       -- false until the company is approved, or while a post is held
alter table jobs add column if not exists held text not null default '';            -- why the owner has to look at this post first
alter table jobs add column if not exists expires_at timestamptz;
alter table jobs add column if not exists employment text;
alter table jobs add column if not exists pay_period text not null default 'year';  -- how to show the pay; amounts are always per year
alter table jobs add column if not exists questions jsonb not null default '[]';
create index if not exists jobs_company on jobs (company_id) where company_id is not null;

-- People choose whether employers can find them. people_id is what an employer sees instead of the account id.
alter table profiles add column if not exists people_id uuid not null default gen_random_uuid();
alter table profiles add column if not exists open_to_work boolean not null default false;
create unique index if not exists profiles_people on profiles (people_id);

create table if not exists resume_files (
  user_id text primary key references profiles (user_id) on delete cascade,
  name    text not null,
  pdf     bytea not null
);

-- One person in one job's hiring list, either because they applied or because the company invited them.
-- "shared" is what the person chose to send. It stays empty until they apply or say yes.
create table if not exists candidates (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references companies (id) on delete cascade,
  job_id      text not null references jobs (id) on delete cascade,
  user_id     text not null references profiles (user_id) on delete cascade,
  source      text not null check (source in ('applied', 'invited')),
  stage       text not null check (stage in ('invited', 'declined', 'new', 'shortlist', 'interview', 'offer', 'hired', 'no')),
  message     text not null default '',        -- the company's invitation
  shared      jsonb not null default '{}',
  note        text not null default '',        -- the company's private note
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  answered_at timestamptz,                     -- when the company first moved them on
  unique (job_id, user_id)
);
create index if not exists candidates_company on candidates (company_id, created_at desc);
create index if not exists candidates_person on candidates (user_id);

create table if not exists reports (
  id         bigint generated always as identity primary key,
  job_id     text not null references jobs (id) on delete cascade,
  user_id    text not null references profiles (user_id) on delete cascade,
  reason     text not null,
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  unique (job_id, user_id)
);

create table if not exists payments (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid references companies (id) on delete set null,
  plan       text not null,
  amount     integer not null,                 -- rupees
  link_id    text unique,                      -- Razorpay payment link
  status     text not null default 'open' check (status in ('open', 'paid')),
  created_at timestamptz not null default now(),
  paid_at    timestamptz
);
-- Candidate workspace. Additive, independent of the job scan and safe to replay.
create table if not exists candidate_drafts (
  user_id text not null,
  job_id text not null,
  revision uuid not null default gen_random_uuid(),
  data jsonb not null,
  state text not null default 'draft' check (state in ('draft','scheduled','review','sent')),
  channel text check (channel in ('ascend','gmail')),
  due_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key(user_id, job_id),
  foreign key(user_id, job_id) references applications(user_id, job_id) on delete cascade,
  check (state <> 'scheduled' or (due_at is not null and channel is not null))
);
create index if not exists drafts_due on candidate_drafts(due_at) where state = 'scheduled';

create table if not exists candidate_mailboxes (
  user_id text primary key references profiles(user_id) on delete cascade,
  address text not null,
  sealed_token text not null,
  version uuid not null default gen_random_uuid()
);

create table if not exists candidate_usage (
  user_id text primary key references profiles(user_id) on delete cascade,
  day date not null,
  jobs integer not null
);

-- Private, redacted source records. No scheduler reads this table.
create table if not exists desktop_archive (
  user_id text not null references profiles(user_id) on delete cascade,
  source text not null,
  collection text not null,
  records jsonb not null check (jsonb_typeof(records) = 'array'),
  imported_at timestamptz not null default now(),
  primary key(user_id, source, collection)
);

-- Delivery safeguards
create table if not exists candidate_deliveries (
  user_id text not null references profiles(user_id) on delete cascade,
  job_id text not null,
  revision uuid not null default gen_random_uuid(),
  state text not null check(state in ('review','sent')),
  channel text not null check(channel in ('ascend','gmail','desktop')),
  started_at timestamptz not null default now(),
  primary key (user_id,job_id)
);

create table if not exists submitted_resumes (
  candidate_id uuid primary key references candidates(id) on delete cascade,
  name text not null,
  pdf bytea not null
);

-- Outreach has its own lifecycle. Sending a note must never submit an application.
create table if not exists candidate_outreach (
  user_id text not null references profiles(user_id) on delete cascade,
  job_id text not null,
  channel text not null check (channel in ('gmail','linkedin')),
  company text not null,
  title text not null,
  recipient text not null,
  subject text not null,
  body text not null,
  revision uuid not null default gen_random_uuid(),
  state text not null default 'draft' check (state in ('draft','scheduled','review','sent')),
  mailbox_version uuid,
  job_version text,
  pause_reason text,
  sender text,
  due_at timestamptz,
  updated_at timestamptz not null default now(),
  attempted_at timestamptz,
  sent_at timestamptz,
  manual boolean not null default false,
  primary key (user_id,job_id,channel),
  check (state <> 'scheduled' or (due_at is not null and (channel='linkedin' or mailbox_version is not null))),
  check (state <> 'review' or (channel='gmail' and attempted_at is not null)),
  check ((state='sent') = (sent_at is not null))
);
create index if not exists outreach_due on candidate_outreach(due_at) where state='scheduled' and channel='gmail';

-- Additive and safe to replay. Account deletion and withdrawal remove related private data.
create table if not exists search_agents (
  user_id text primary key references profiles(user_id) on delete cascade,
  revision uuid not null default gen_random_uuid(),
  mode text not null check (mode in ('off','draft','apply')),
  daily integer not null check (daily between 1 and 10),
  ai boolean not null default false,
  consent text not null,
  updated_at timestamptz not null default now()
);
create table if not exists search_runs (
  user_id text not null references search_agents(user_id) on delete cascade,
  day date not null default (now() at time zone 'UTC')::date,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  results jsonb not null default '[]',
  note text not null default '',
  primary key(user_id,day)
);
create table if not exists interviews (
  candidate_id uuid primary key references candidates(id) on delete cascade,
  revision uuid not null default gen_random_uuid(),
  starts timestamptz not null,
  format text not null check (format in ('video','phone','onsite')),
  instructions text not null,
  status text not null default 'proposed' check (status in ('proposed','accepted','change')),
  reply text not null default ''
);

-- Desk release. Existing schedules and applications keep their behavior.
alter table search_agents add column if not exists plan jsonb;
alter table search_agents add column if not exists next_run timestamptz;
alter table search_agents add column if not exists missed_at timestamptz;
create index if not exists agent_due on search_agents(next_run) where next_run is not null;

create table if not exists assessments (
  candidate_id uuid primary key references candidates(id) on delete cascade,
  revision uuid not null default gen_random_uuid(),
  title text not null,
  link text not null,
  due timestamptz not null,
  status text not null default 'pending' check(status in ('pending','done','declined')),
  updated_at timestamptz not null default now()
);

create table if not exists application_updates (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references profiles(user_id) on delete cascade,
  job_id text not null,
  title text not null,
  company text not null,
  kind text not null check(kind in ('assessment','interview','receipt','reply')),
  body text not null,
  link text not null default '',
  due timestamptz,
  done boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists updates_by_user on application_updates(user_id,done,created_at desc);
