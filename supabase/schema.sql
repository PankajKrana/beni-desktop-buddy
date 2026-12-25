-- Run this in Supabase Dashboard → SQL Editor to enable the real waitlist.
create table if not exists public.waitlist (
  id bigint generated always as identity primary key,
  email text not null,
  name text,
  wish text,
  heard_from text,
  created_at timestamptz not null default now()
);

-- Keep visitor emails private: allow public INSERT only, no public SELECT.
alter table public.waitlist enable row level security;

drop policy if exists "Allow public waitlist signup" on public.waitlist;
create policy "Allow public waitlist signup"
  on public.waitlist
  for insert
  to anon
  with check (char_length(email) between 3 and 254);
