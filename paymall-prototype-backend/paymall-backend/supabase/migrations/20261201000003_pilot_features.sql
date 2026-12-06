-- 05_pilot_features.sql  (run once in SQL Editor, after 04_catalog_migration.sql)
-- Adds: spoken-undo support, live action log details, session + latency metrics,
--       pricing rates, and per-store cost / latency reports.

-- 1. ACTION LOG: details for undo and grouping of multi-item changes
alter table audit_logs add column if not exists details jsonb;       -- {kind, name, from, to} for undoable changes
alter table audit_logs add column if not exists batch_id uuid;       -- items changed together share one batch
alter table audit_logs add column if not exists undone_at timestamptz;
create index if not exists audit_logs_actor_idx on audit_logs (actor_id, created_at desc);

-- 2. PRICING RATES (edit these rows when Google changes prices; reports read them)
create table if not exists pricing_rates (
  key text primary key,
  value numeric not null,
  note text,
  updated_at timestamptz not null default now()
);
insert into pricing_rates (key, value, note) values
  ('audio_in',    3.00,  'USD per 1M audio input tokens (gemini-3.8-live, paid tier). Audio = 25 tokens per second'),
  ('audio_out',   12.00, 'USD per 1M audio output tokens'),
  ('text_in',     0.75,  'USD per 1M text input tokens'),
  ('text_out',    4.50,  'USD per 1M text output tokens; thinking tokens are billed at this rate'),
  ('inr_per_usd', 90,    'EDIT ME: use the current exchange rate')
on conflict (key) do nothing;

create or replace function pricing_rate(k text) returns numeric
language sql stable as $$ select value from pricing_rates where key = k $$;

-- 3. SESSIONS AND METRICS
create table if not exists agent_sessions (
  session_id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores(store_id) on delete cascade,
  business_user_id uuid references business_users(business_user_id) on delete set null,
  model text,
  input_mode text,                                   -- auto or push_to_talk
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  mic_seconds numeric(10,2) not null default 0,      -- audio actually streamed to Gemini
  playback_seconds numeric(10,2) not null default 0, -- audio received from Gemini
  turns int not null default 0
);

create table if not exists agent_metrics (
  metric_id uuid primary key default gen_random_uuid(),
  session_id uuid references agent_sessions(session_id) on delete cascade,
  store_id uuid not null references stores(store_id) on delete cascade,
  business_user_id uuid references business_users(business_user_id) on delete set null,
  kind text not null check (kind in ('tool','turn','usage')),
  tool text,
  ms_speech_to_toolcall int,   -- last voice heard -> Gemini asked for the tool
  ms_tool_roundtrip int,       -- tool requested -> database result back in the browser
  ms_tool_server int,          -- time spent inside the Edge Function (includes the database)
  ms_to_first_audio int,       -- result sent back -> first sound of the spoken answer
  ms_total int,                -- last voice heard -> first sound of the answer
  ok boolean,
  tok_audio_in int, tok_audio_out int, tok_text_in int, tok_text_out int, tok_thoughts int,
  raw jsonb,
  created_at timestamptz not null default now()
);
create index if not exists agent_metrics_store_idx on agent_metrics (store_id, created_at desc);

-- 4. SECURITY: each store sees and writes only its own rows
alter table pricing_rates enable row level security;
alter table agent_sessions enable row level security;
alter table agent_metrics enable row level security;

create policy pricing_rates_read on pricing_rates for select to authenticated using (true);

create policy sessions_read   on agent_sessions for select to authenticated using (store_id = current_store_id());
create policy sessions_insert on agent_sessions for insert to authenticated with check (store_id = current_store_id());
create policy sessions_update on agent_sessions for update to authenticated using (store_id = current_store_id());

create policy metrics_read   on agent_metrics for select to authenticated using (store_id = current_store_id());
create policy metrics_insert on agent_metrics for insert to authenticated with check (store_id = current_store_id());

-- 5. REPORTS (run in SQL Editor; security_invoker keeps each store limited to its own rows when read through the API)

-- Voice-to-database latency per tool. voice_to_db = last voice heard -> database result returned.
create or replace view agent_latency_report with (security_invoker = true) as
select coalesce(tool, 'ALL TOOLS') as tool,
       count(*) as calls,
       round(percentile_cont(0.5)  within group (order by ms_speech_to_toolcall + ms_tool_roundtrip)) as voice_to_db_p50_ms,
       round(percentile_cont(0.95) within group (order by ms_speech_to_toolcall + ms_tool_roundtrip)) as voice_to_db_p95_ms,
       round(percentile_cont(0.5)  within group (order by ms_speech_to_toolcall)) as understand_p50_ms,
       round(percentile_cont(0.5)  within group (order by ms_tool_roundtrip))     as tool_roundtrip_p50_ms,
       round(percentile_cont(0.5)  within group (order by ms_tool_server))        as edge_function_p50_ms,
       round(percentile_cont(0.5)  within group (order by ms_total))              as ask_to_answer_p50_ms,
       round(percentile_cont(0.95) within group (order by ms_total))              as ask_to_answer_p95_ms
from agent_metrics
where kind = 'tool' and ms_speech_to_toolcall is not null and ms_tool_roundtrip is not null
group by rollup (tool);

-- Gemini cost per store per day, two ways: from reported tokens and from minutes of audio (cross-check)
create or replace view store_unit_costs_daily with (security_invoker = true) as
with u as (
  select store_id, (created_at at time zone 'Asia/Kolkata')::date as day,
         sum(coalesce(tok_audio_in, 0))  as a_in,  sum(coalesce(tok_audio_out, 0)) as a_out,
         sum(coalesce(tok_text_in, 0))   as t_in,  sum(coalesce(tok_text_out, 0) + coalesce(tok_thoughts, 0)) as t_out
  from agent_metrics where kind = 'usage' group by 1, 2
),
s as (
  select store_id, (started_at at time zone 'Asia/Kolkata')::date as day,
         count(*) as sessions, sum(mic_seconds) as mic_s, sum(playback_seconds) as play_s
  from agent_sessions group by 1, 2
)
select st.name as store,
       coalesce(s.day, u.day) as day,
       coalesce(s.sessions, 0) as sessions,
       round(coalesce(s.mic_s, 0) / 60, 1) as mic_minutes,
       round(coalesce(s.play_s, 0) / 60, 1) as agent_speech_minutes,
       round((coalesce(u.a_in,0) * pricing_rate('audio_in') + coalesce(u.a_out,0) * pricing_rate('audio_out')
            + coalesce(u.t_in,0) * pricing_rate('text_in') + coalesce(u.t_out,0) * pricing_rate('text_out')) / 1e6, 4) as gemini_usd_from_tokens,
       round((coalesce(s.mic_s,0) * 25 * pricing_rate('audio_in') + coalesce(s.play_s,0) * 25 * pricing_rate('audio_out')) / 1e6, 4) as gemini_usd_from_minutes
from s
full join u on u.store_id = s.store_id and u.day = s.day
join stores st on st.store_id = coalesce(s.store_id, u.store_id);

create or replace view store_unit_costs_monthly with (security_invoker = true) as
select store,
       date_trunc('month', day)::date as month,
       count(*) as active_days,
       sum(sessions) as sessions,
       sum(mic_minutes) as mic_minutes,
       sum(gemini_usd_from_tokens) as gemini_usd_from_tokens,
       sum(gemini_usd_from_minutes) as gemini_usd_from_minutes,
       round(sum(gemini_usd_from_tokens) * pricing_rate('inr_per_usd'), 2) as gemini_inr_from_tokens,
       round(sum(gemini_usd_from_tokens) * pricing_rate('inr_per_usd') / nullif(count(*), 0), 2) as gemini_inr_per_active_day
from store_unit_costs_daily
group by store, date_trunc('month', day);
