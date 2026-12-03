-- RAKESH AI CALLING: initial database schema
-- Review this SQL and run it in Supabase SQL Editor.
-- Keep service-role keys on the server only. Never expose them in browser code.
create extension if not exists pgcrypto;
create table if not exists public.agent_settings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_name text not null default 'RAKESH BARAIYA',
  business_knowledge text not null default '',
  voice_language text not null default 'gu-IN',
  voice_style text not null default 'female',
  script_one text not null default '',
  script_two text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id)
);
create table if not exists public.call_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  phone_number text not null,
  status text not null default 'queued' check (status in ('queued','ringing','in_progress','completed','declined','no_answer','failed','cancelled')),
  consent_result text check (consent_result is null or consent_result in ('yes','no','unclear')),
  script_one_snapshot text not null,
  script_two_snapshot text not null,
  started_at timestamptz,
  ended_at timestamptz,
  duration_seconds integer,
  provider_call_id text,
  summary text,
  transcript_text text,
  created_at timestamptz not null default now()
);
create table if not exists public.call_messages (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null references public.call_sessions(id) on delete cascade,
  speaker text not null check (speaker in ('assistant','customer','system')),
  message_text text not null,
  occurred_at timestamptz not null default now()
);
create index if not exists call_sessions_owner_created_idx on public.call_sessions(owner_id, created_at desc);
create index if not exists call_messages_call_occurred_idx on public.call_messages(call_id, occurred_at);
alter table public.agent_settings enable row level security;
alter table public.call_sessions enable row level security;
alter table public.call_messages enable row level security;
drop policy if exists "Owners manage their agent settings" on public.agent_settings;
create policy "Owners manage their agent settings" on public.agent_settings for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
drop policy if exists "Owners view their calls" on public.call_sessions;
create policy "Owners view their calls" on public.call_sessions for select using (auth.uid() = owner_id);
drop policy if exists "Owners create their calls" on public.call_sessions;
create policy "Owners create their calls" on public.call_sessions for insert with check (auth.uid() = owner_id);
drop policy if exists "Owners update their calls" on public.call_sessions;
create policy "Owners update their calls" on public.call_sessions for update using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
drop policy if exists "Owners view messages for their calls" on public.call_messages;
create policy "Owners view messages for their calls" on public.call_messages for select using (
  exists (select 1 from public.call_sessions c where c.id = call_messages.call_id and c.owner_id = auth.uid())
);
-- Insert call_messages from a trusted server-side webhook/Edge Function only.
-- Do not add an anonymous/public insert policy for transcripts.