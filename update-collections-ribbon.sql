-- تعديل: Ribbon للكوليكشنز
-- شغّله مرة واحدة من Supabase > SQL Editor

alter table public.collections
  add column if not exists ribbon_text text not null default '' check (char_length(ribbon_text) <= 30);
alter table public.collections
  add column if not exists ribbon_color text not null default 'coral' check (ribbon_color in ('coral', 'sage', 'gold', 'dark'));

create or replace function public.get_catalog()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'settings', (
      select jsonb_build_object(
        'whatsapp', s.whatsapp_number,
        'instagram', s.instagram_url,
        'reviewsLink', s.reviews_link_url,
        'currency', s.currency
      ) from public.settings s where s.id = 1
    ),
    'collections', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', c.id, 'name', c.name, 'desc', c.description, 'cover', c.cover_url, 'icon', c.icon,
          'ribbon', case when c.ribbon_text <> ''
                         then jsonb_build_object('text', c.ribbon_text, 'color', c.ribbon_color)
                         else null end
        )
        order by c.sort_order, c.created_at
      ) from public.collections c where c.is_active
    ), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'collectionId', p.collection_id,
          'name', p.name,
          'desc', p.description,
          'images', to_jsonb(p.images),
          'icon', p.icon,
          'ribbon', case when p.ribbon_text <> ''
                         then jsonb_build_object('text', p.ribbon_text, 'color', p.ribbon_color)
                         else null end,
          'hidePrice', (p.hide_price or c.hide_prices),
          'price', case when p.hide_price or c.hide_prices then null else p.price end,
          'sizes', case
            when p.sizes is null then null
            when p.hide_price or c.hide_prices then (
              select jsonb_agg(jsonb_build_object('label', s.value ->> 'label') order by s.n)
              from jsonb_array_elements(p.sizes) with ordinality as s(value, n))
            else p.sizes end,
          'tiers', case
            when p.quantity_tiers is null then null
            when p.hide_price or c.hide_prices then (
              select jsonb_agg(jsonb_build_object('min', t.value -> 'min', 'max', t.value -> 'max') order by t.n)
              from jsonb_array_elements(p.quantity_tiers) with ordinality as t(value, n))
            else p.quantity_tiers end
        )
        order by p.sort_order, p.created_at
      )
      from public.products p
      join public.collections c on c.id = p.collection_id
      where p.is_active and c.is_active
    ), '[]'::jsonb),
    'shipping', coalesce((
      select jsonb_agg(jsonb_build_object('name', r.name, 'price', r.price) order by r.sort_order, r.id)
      from public.shipping_rates r where r.is_active
    ), '[]'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(v.url order by v.sort_order, v.id) from public.review_images v
    ), '[]'::jsonb)
  );
$$;
