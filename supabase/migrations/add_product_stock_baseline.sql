alter table public.products
  add column if not exists stock_baseline jsonb;

notify pgrst, 'reload schema';
