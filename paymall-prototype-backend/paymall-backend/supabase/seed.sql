-- Demo data for local development. Runs automatically on `supabase start` and `supabase db reset`.
-- Two stores share ONE products catalog; each store has its own price, cost and stock in inventory.
do $$
declare
  s1 uuid; s2 uuid; pid uuid; pepsi uuid; sugar uuid; r record;
begin
  insert into stores (name, address, phone) values ('Demo Mart', 'Pimpri, Pune', '9999900000') returning store_id into s1;
  insert into stores (name, address, phone) values ('Corner Kirana', 'Chinchwad, Pune', '9999911111') returning store_id into s2;

  for r in select * from (values
    ('Maggi',               'Noodles',     'pcs', '9000000000011', 14,  12,  40, 10),
    ('Maggi',               'Noodles',     'pcs', '9000000000028', 15,  13,  10, 10),
    ('Pepsi',               'Cold drinks', 'pcs', '9000000000035', 40,  34,  12,  6),
    ('Coca Cola',           'Cold drinks', 'pcs', '9000000000042', 40,  34,   8,  6),
    ('Maaza',               'Cold drinks', 'pcs', '9000000000059', 20,  17,   3,  6),
    ('Sugar',               'Grocery',     'kg',  '9000000000066', 45,  40,  25,  5),
    ('Fortune Mustard Oil', 'Grocery',     'ltr', '9000000000073', 160, 145,  4,  5)
  ) as v(name, category, unit, barcode, price, cost, qty, low)
  loop
    insert into products (name, category, unit, barcode) values (r.name, r.category, r.unit, r.barcode) returning product_id into pid;
    insert into inventory (product_id, store_id, quantity, low_stock_level, price, cost_price)
    values (pid, s1, r.qty, r.low, r.price, r.cost);
    if r.name = 'Pepsi' then pepsi := pid; end if;
    if r.name = 'Sugar' then sugar := pid; end if;
  end loop;

  -- the second store sells the SAME Pepsi and Sugar products at its own prices
  insert into inventory (product_id, store_id, quantity, low_stock_level, price, cost_price) values
    (pepsi, s2, 30, 6, 38, 33),
    (sugar, s2, 60, 5, 44, 39);
end $$;
