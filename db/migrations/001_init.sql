create table runs (
  id uuid primary key default gen_random_uuid(),
  job text not null check (job in ('premarket','intraday','preclose','postclose')),
  slot smallint not null default 1,
  trade_date date not null,
  status text not null default 'running' check (status in ('running','success','failed','skipped')),
  forced boolean not null default false,
  dry_run boolean not null,
  conditions_version int,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  error text,
  state_json jsonb
);
-- The per-job-per-day lock: a second trigger for the same slot cannot insert its row.
create unique index runs_lock on runs (job, slot, trade_date) where not forced and status in ('running','success');
create index runs_started on runs (started_at desc);

create table emails (
  id bigint generated always as identity primary key,
  direction text not null check (direction in ('in','out')),
  message_id text unique,
  in_reply_to text,
  from_addr text not null,
  to_addr text not null,
  subject text not null,
  body text,
  authenticated boolean,
  classification text,
  action_taken text,
  status text not null check (status in ('received','processed','queued','sent','failed')),
  run_id uuid references runs(id),
  created_at timestamptz not null default now()
);
create index emails_created on emails (created_at desc);

create table conditions (
  version int primary key,
  effective_at timestamptz not null default now(),
  params_json jsonb not null,
  source_email_id bigint references emails(id),
  changed_by text not null,
  summary text not null
);

create table news_items (
  id bigint generated always as identity primary key,
  source text not null,
  external_id text not null,
  url text not null,
  headline text not null,
  summary text,
  excerpt text,
  symbols text[] not null default '{}',
  cluster_id text,
  published_at timestamptz not null,
  detected_at timestamptz not null default now(),
  link_verified_at timestamptz,
  link_status int,
  unique (source, external_id)
);
create index news_published on news_items (published_at desc);
create index news_symbols on news_items using gin (symbols);
create index news_cluster on news_items (cluster_id);

create table candidates (
  id bigint generated always as identity primary key,
  run_id uuid not null references runs(id),
  news_item_id bigint not null references news_items(id),
  ticker text not null,
  event_type text not null,
  direction text not null,
  extraction_json jsonb not null,
  score_json jsonb,
  score double precision,
  decision text not null check (decision in ('traded','simulated','skipped','failed')),
  skip_reason text,
  created_at timestamptz not null default now(),
  check (decision <> 'skipped' or skip_reason is not null)
);
create index candidates_created on candidates (created_at desc);
create index candidates_ticker on candidates (ticker);

create table trades (
  id bigint generated always as identity primary key,
  ticker text not null,
  sector text,
  status text not null check (status in ('simulated','pending','open','closed','cancelled')),
  -- Not null: a trade cannot exist without the news event that caused it.
  candidate_id bigint not null references candidates(id),
  news_item_id bigint not null references news_items(id),
  conditions_version int not null references conditions(version),
  client_order_id text not null unique,
  qty integer not null check (qty > 0),
  position_pct double precision not null,
  reason text not null,
  timeline_json jsonb not null default '{}',
  entry_date date not null,
  hold_until date not null,
  entry_price numeric(14,4),
  entry_at timestamptz,
  take_profit numeric(14,4) not null,
  stop_loss numeric(14,4) not null,
  exit_price numeric(14,4),
  exit_at timestamptz,
  exit_reason text check (exit_reason in ('take_profit','stop_loss','time','pilot_end','trim','manual')),
  pnl numeric(14,2),
  return_pct double precision,
  spy_return_pct double precision,
  excess_return_pct double precision,
  lesson text,
  created_at timestamptz not null default now()
);
create unique index trades_one_open_per_ticker on trades (ticker) where status in ('pending','open');
create index trades_created on trades (created_at desc);

create table orders (
  alpaca_order_id text primary key,
  client_order_id text not null,
  trade_id bigint references trades(id),
  ticker text not null,
  side text not null check (side in ('buy','sell')),
  role text not null check (role in ('entry','take_profit','stop_loss','exit','trim')),
  qty numeric(14,4) not null,
  filled_qty numeric(14,4) not null default 0,
  filled_avg_price numeric(14,4),
  status text not null,
  submitted_at timestamptz,
  filled_at timestamptz,
  updated_at timestamptz not null default now()
);
create index orders_trade on orders (trade_id);
create index orders_ticker on orders (ticker);

create table source_trust (
  source text primary key,
  alpha double precision not null default 2,
  beta double precision not null default 2,
  updated_at timestamptz not null default now()
);
create table event_type_trust (
  event_type text primary key,
  alpha double precision not null default 2,
  beta double precision not null default 2,
  updated_at timestamptz not null default now()
);
create table trust_history (
  id bigint generated always as identity primary key,
  trade_id bigint not null references trades(id),
  kind text not null check (kind in ('source','event_type')),
  key text not null,
  trust_before double precision not null,
  trust_after double precision not null,
  why text not null,
  created_at timestamptz not null default now(),
  unique (trade_id, kind, key) -- a re-run cannot learn from the same trade twice
);

create table llm_calls (
  id bigint generated always as identity primary key,
  run_id uuid references runs(id),
  purpose text not null,
  model text not null,
  tokens_in int not null,
  tokens_out int not null,
  cost_usd numeric(12,6) not null,
  latency_ms int not null,
  ok boolean not null,
  created_at timestamptz not null default now()
);
create index llm_calls_created on llm_calls (created_at desc);

create table portfolio_snapshots (
  id bigint generated always as identity primary key,
  run_id uuid references runs(id),
  taken_at timestamptz not null default now(),
  equity numeric(14,2) not null,
  cash numeric(14,2) not null,
  spy_price numeric(14,4),
  largest_position_pct double precision,
  positions_json jsonb not null
);
create index snapshots_taken on portfolio_snapshots (taken_at desc);

create table families (
  id int primary key,
  name text not null,
  share_pct double precision not null check (share_pct > 0 and share_pct <= 100)
);

create table settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table ticker_sectors (
  ticker text primary key,
  cik bigint,
  sic text,
  sector text,
  updated_at timestamptz not null default now()
);
