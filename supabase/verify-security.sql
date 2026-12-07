-- Memorina: read-only checks. Run in Supabase > SQL Editor.
-- Nothing here changes anything; it only prints what the live database is doing.

-- 1) Admin access must require MFA (aal2), not just a password.
--    Expect the body to end with: coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
select pg_get_functiondef('public.is_admin()'::regprocedure) as is_admin_definition;

-- 2) create_order must carry the order rate limits.
--    Expect true (it looks for the 'rate_limited' exception).
select position('rate_limited' in pg_get_functiondef('public.create_order(jsonb)'::regprocedure)) > 0
  as create_order_has_rate_limit;

-- 3) Visitors must not reach the tables directly.
--    Expect: anon false for every table; only the two functions executable.
select has_table_privilege('anon', 'public.orders', 'SELECT')       as anon_can_read_orders,
       has_table_privilege('anon', 'public.orders', 'INSERT')       as anon_can_insert_orders,
       has_table_privilege('anon', 'public.products', 'SELECT')     as anon_can_read_products,
       has_function_privilege('anon', 'public.create_order(jsonb)', 'EXECUTE') as anon_can_create_order,
       has_function_privilege('anon', 'public.get_catalog()', 'EXECUTE')      as anon_can_read_catalog;

-- 4) Every table with data must have RLS on.
select relname as table_name, relrowsecurity as rls_enabled
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by 1;

-- 5) The policies that gate admin reads, and whether they use is_admin().
select tablename, policyname, cmd, qual
from pg_policies
where schemaname = 'public'
order by 1, 2;
