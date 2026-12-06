-- 06_transcriber_costs.sql  (run once in SQL Editor, after 05_pilot_features.sql)
-- Records the separate transcriber's usage and adds its cost to the per-store reports.

alter table agent_sessions add column if not exists transcribe_seconds numeric(10,2) not null default 0; -- your audio sent to the transcriber
alter table agent_sessions add column if not exists transcribe_chars int not null default 0;             -- characters of text it returned

insert into pricing_rates (key, value, note) values
  ('transcribe_in',  3.50, 'USD per 1M audio input tokens, gemini-3.5-transcribe-live. From third-party price trackers: confirm on Google''s pricing page'),
  ('transcribe_out', 21.00, 'USD per 1M text output tokens, gemini-3.5-transcribe-live. Confirm on Google''s pricing page')
on conflict (key) do nothing;

-- Daily cost per store: same columns as before, plus transcriber_usd at the end
create or replace view store_unit_costs_daily with (security_invoker = true) as
with u as (
  select store_id, (created_at at time zone 'Asia/Kolkata')::date as day,
         sum(coalesce(tok_audio_in, 0))  as a_in,  sum(coalesce(tok_audio_out, 0)) as a_out,
         sum(coalesce(tok_text_in, 0))   as t_in,  sum(coalesce(tok_text_out, 0) + coalesce(tok_thoughts, 0)) as t_out
  from agent_metrics where kind = 'usage' group by 1, 2
),
s as (
  select store_id, (started_at at time zone 'Asia/Kolkata')::date as day,
         count(*) as sessions, sum(mic_seconds) as mic_s, sum(playback_seconds) as play_s,
         sum(transcribe_seconds) as tr_s, sum(transcribe_chars) as tr_c
  from agent_sessions group by 1, 2
)
select st.name as store,
       coalesce(s.day, u.day) as day,
       coalesce(s.sessions, 0) as sessions,
       round(coalesce(s.mic_s, 0) / 60, 1) as mic_minutes,
       round(coalesce(s.play_s, 0) / 60, 1) as agent_speech_minutes,
       round((coalesce(u.a_in,0) * pricing_rate('audio_in') + coalesce(u.a_out,0) * pricing_rate('audio_out')
            + coalesce(u.t_in,0) * pricing_rate('text_in') + coalesce(u.t_out,0) * pricing_rate('text_out')) / 1e6, 4) as gemini_usd_from_tokens,
       round((coalesce(s.mic_s,0) * 25 * pricing_rate('audio_in') + coalesce(s.play_s,0) * 25 * pricing_rate('audio_out')) / 1e6, 4) as gemini_usd_from_minutes,
       round((coalesce(s.tr_s,0) * 25 * pricing_rate('transcribe_in') + (coalesce(s.tr_c,0) / 4.0) * pricing_rate('transcribe_out')) / 1e6, 4) as transcriber_usd
from s
full join u on u.store_id = s.store_id and u.day = s.day
join stores st on st.store_id = coalesce(s.store_id, u.store_id);

-- Monthly roll-up: same columns as before, plus transcriber_usd at the end
create or replace view store_unit_costs_monthly with (security_invoker = true) as
select store,
       date_trunc('month', day)::date as month,
       count(*) as active_days,
       sum(sessions) as sessions,
       sum(mic_minutes) as mic_minutes,
       sum(gemini_usd_from_tokens) as gemini_usd_from_tokens,
       sum(gemini_usd_from_minutes) as gemini_usd_from_minutes,
       round(sum(gemini_usd_from_tokens) * pricing_rate('inr_per_usd'), 2) as gemini_inr_from_tokens,
       round(sum(gemini_usd_from_tokens) * pricing_rate('inr_per_usd') / nullif(count(*), 0), 2) as gemini_inr_per_active_day,
       sum(transcriber_usd) as transcriber_usd
from store_unit_costs_daily
group by store, date_trunc('month', day);
