-- تعديل: ربط الأوردرات بجوجل شيت ونظام التيم (يتظبط من لوحة التحكم)
-- شغّله مرة واحدة من Supabase > SQL Editor

create extension if not exists pg_net;

create table if not exists public.integrations (
  id int primary key default 1 check (id = 1),
  sheet_url text not null default '' check (sheet_url = '' or sheet_url ~ '^https://[^[:space:]<>"'']+$'),
  team_url text not null default '' check (team_url = '' or team_url ~ '^https://[^[:space:]<>"'']+$'),
  team_token text not null default '' check (char_length(team_token) <= 500),
  updated_at timestamptz not null default now()
);
insert into public.integrations (id) values (1) on conflict do nothing;

alter table public.integrations enable row level security;
drop policy if exists integrations_admin on public.integrations;
create policy integrations_admin on public.integrations
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

revoke all on public.integrations from anon, authenticated;
grant select on public.integrations to authenticated;
grant update (sheet_url, team_url, team_token, updated_at) on public.integrations to authenticated;

create or replace function public.notify_new_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  cfg public.integrations;
  payload jsonb;
  headers jsonb;
begin
  select * into cfg from public.integrations where id = 1;
  if not found then
    return new;
  end if;

  payload := jsonb_build_object('type', 'INSERT', 'table', 'orders', 'record', to_jsonb(new) - 'ip_hash');
  headers := jsonb_build_object('Content-Type', 'application/json');

  if cfg.sheet_url <> '' then
    begin
      perform net.http_post(url := cfg.sheet_url, body := payload, headers := headers);
    exception when others then
      null;
    end;
  end if;

  if cfg.team_url <> '' then
    begin
      if cfg.team_token <> '' then
        headers := headers || jsonb_build_object('Authorization', 'Bearer ' || cfg.team_token);
      end if;
      perform net.http_post(url := cfg.team_url, body := payload, headers := headers);
    exception when others then
      null;
    end;
  end if;

  return new;
end;
$$;

drop trigger if exists orders_notify on public.orders;
create trigger orders_notify
  after insert on public.orders
  for each row execute function public.notify_new_order();
