-- Utsav Entry schema. Only what entry needs: employee ID, name, registration status, entry record.

create table if not exists settings (
  id int primary key default 1 check (id = 1),
  event_name text not null default 'Utsav',
  checkin_open boolean not null default false,
  volunteer_pin_hash text,
  volunteer_version int not null default 1,
  admin_version int not null default 1,
  updated_at timestamptz not null default now()
);
insert into settings (id) values (1) on conflict do nothing;

create table if not exists employees (
  emp_id text primary key check (emp_id ~ '^[0-9]{4,15}$'),
  name text not null check (length(name) between 1 and 120),
  registered boolean not null,
  source text not null default 'list' check (source in ('list', 'walk_in')),
  pass_nonce bytea unique check (pass_nonce is null or length(pass_nonce) = 16),
  pass_device text,
  pass_issued_at timestamptz,
  entered_at timestamptz,
  entered_by text,
  entry_method text check (entry_method in ('scan', 'manual')),
  entry_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((entered_at is null) = (entry_method is null))
);
create index if not exists employees_entered_idx on employees (entered_at desc) where entered_at is not null;
create index if not exists employees_device_idx on employees (pass_device) where pass_device is not null;

create table if not exists audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor text not null,
  action text not null,
  emp_id text,
  detail jsonb
);
create index if not exists audit_log_at_idx on audit_log (at desc);

-- Fixed-window rate-limit counters (one row per key per window).
create table if not exists rate_counters (
  key text not null,
  window_start timestamptz not null,
  hits int not null default 1,
  primary key (key, window_start)
);
