-- CINEVA IPTV Device Activation & Licensing Schema for Supabase PostgreSQL
-- Strict Privacy: Stores ONLY anonymous Device ID, platform, app_version, and optional playlist_label.
-- NEVER stores Xtream URLs, usernames, passwords, M3U URLs, or watch history.

create table if not exists public.devices (
  device_id text primary key,
  platform text not null default 'Web',
  app_version text not null default '1.0.0',
  playlist_label text,
  status text not null default 'active' check (status in ('active', 'blocked', 'pending')),
  expires_at timestamptz,
  admin_note text,
  last_seen timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists devices_last_seen_idx on public.devices (last_seen desc);

create table if not exists public.app_settings (
  id integer primary key default 1,
  default_mode text not null default 'open' check (default_mode in ('open', 'trial', 'locked')),
  trial_days integer not null default 7 check (trial_days >= 1 and trial_days <= 3650),
  support_contact text not null default '',
  updated_at timestamptz not null default now()
);

insert into public.app_settings (id, default_mode, trial_days, support_contact)
values (1, 'open', 7, '')
on conflict (id) do nothing;
