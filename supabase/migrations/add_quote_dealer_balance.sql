alter table public.orders
  add column if not exists include_in_dealer_balance boolean not null default false;
