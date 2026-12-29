create table departments (
  id text primary key,
  name text not null,
  slug text not null unique,
  lead_id text,
  created_at timestamptz not null default now()
);

create table people (
  id text primary key,
  email text not null unique check (email = lower(email)),
  name text not null,
  department_id text references departments (id),
  tint int not null default 0,
  is_admin boolean not null default false,
  is_ceo boolean not null default false,
  is_owner boolean not null default false,
  active boolean not null default true,
  joined_at timestamptz,
  created_at timestamptz not null default now()
);
-- One CEO and one owner at a time.
create unique index people_one_ceo on people (is_ceo) where is_ceo;
create unique index people_one_owner on people (is_owner) where is_owner;
alter table departments add constraint departments_lead_fk foreign key (lead_id) references people (id);

create table sessions (
  -- SHA-256 of the cookie, so a copy of this table can't be used to sign in.
  id text primary key,
  person_id text not null references people (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index sessions_person on sessions (person_id);

create table invites (
  id text primary key,
  email text not null unique check (email = lower(email)),
  department_id text not null references departments (id),
  invited_by text not null references people (id),
  created_at timestamptz not null default now()
);

create table documents (
  slug text primary key,
  -- The one name shown on the SOP, on every version.
  author_id text not null references people (id),
  created_at timestamptz not null default now()
);

create table revisions (
  id text primary key,
  document_slug text references documents (slug),
  base_id text references revisions (id),
  version text,
  title text not null default '',
  type text not null default 'sop' check (type in ('sop', 'policy')),
  department_id text references departments (id),
  support text[] not null default '{}',
  tags text[] not null default '{}',
  summary text not null default '',
  excerpt text not null default '',
  html text not null default '',
  author_id text not null references people (id),
  added_by text references people (id),
  state text not null default 'draft' check (state in ('draft', 'pending-lm', 'pending-final', 'changes', 'rejected', 'published', 'superseded', 'discarded')),
  source text not null default 'blank' check (source in ('paste', 'upload', 'blank', 'update')),
  file_name text not null default '',
  import_report jsonb,
  approver_id text references people (id),
  route_reason text,
  home_department_id text references departments (id),
  decision jsonb,
  -- Fingerprint of the text when changes were asked for, to tell whether the author changed anything.
  asked_print text,
  thread jsonb not null default '[]',
  notices jsonb not null default '{}',
  -- An update that was opened but not changed yet. It's removed again, so it blocks nobody.
  untouched boolean not null default false,
  rv int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  published_at timestamptz,
  check ((state in ('published', 'superseded')) = (version is not null and published_at is not null)),
  check (state not in ('pending-lm', 'pending-final') or (approver_id is not null and approver_id <> author_id))
);
-- One live version and one open update per SOP, and no version number twice.
create unique index revisions_one_live on revisions (document_slug) where state = 'published';
create unique index revisions_one_open on revisions (document_slug) where state in ('draft', 'pending-lm', 'pending-final', 'changes') and document_slug is not null;
create unique index revisions_version on revisions (document_slug, version) where version is not null;
create index revisions_author on revisions (author_id);
create index revisions_pending on revisions (approver_id) where state in ('pending-lm', 'pending-final');

create table notifications (
  id text primary key,
  person_id text not null references people (id) on delete cascade,
  kind text not null check (kind in ('action', 'info')),
  icon text not null,
  title text not null,
  body text not null default '',
  link text not null default '/',
  action text not null default '',
  -- What the notice asks for, so it can be settled when it's no longer needed.
  revision_id text references revisions (id) on delete cascade,
  needs text check (needs in ('review', 'edit')),
  read boolean not null default false,
  done boolean not null default false,
  cleared boolean not null default false,
  created_at timestamptz not null default now()
);
create index notifications_person on notifications (person_id, created_at desc) where not cleared;
create index notifications_revision on notifications (revision_id) where kind = 'action' and not done;

create table problem_reports (
  id text primary key,
  document_slug text not null references documents (slug),
  reported_by text not null references people (id),
  sent_to text not null references people (id),
  body text not null,
  created_at timestamptz not null default now()
);

create table audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  person_id text references people (id),
  action text not null,
  target text not null default '',
  detail text not null default ''
);
create index audit_log_at on audit_log (at desc);

create table settings (
  id int primary key default 1 check (id = 1),
  reading_styles jsonb,
  -- Reminders and escalations are worked out once a day, on the first visit.
  timers_day date
);
insert into settings (id) values (1);
