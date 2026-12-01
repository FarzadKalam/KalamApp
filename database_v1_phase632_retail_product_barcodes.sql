begin;

alter table public.products add column if not exists retail_barcode text;

create or replace function public.normalize_product_retail_barcode()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_code text := nullif(btrim(translate(new.retail_barcode, '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789')), '');
  v_sum integer := 0;
begin
  if v_code is null then
    new.retail_barcode := null;
    return new;
  end if;
  if v_code ~ '^([0-9]{8}|[0-9]{12,14})$' then
    v_code := lpad(v_code, 14, '0');
    for i in 1..14 loop
      v_sum := v_sum + substr(v_code, i, 1)::integer * case when i % 2 = 1 then 3 else 1 end;
    end loop;
    if v_sum % 10 = 0 and v_code ~ '[1-9]' and v_code !~ '^0(02|04|05|2[0-9]|98[0-9]|99)' then
      new.retail_barcode := v_code;
      return new;
    end if;
  end if;
  raise exception using errcode = '23514', message = 'بارکد بسته‌بندی کالا معتبر نیست.';
end;
$$;

drop trigger if exists trg_normalize_product_retail_barcode on public.products;
create trigger trg_normalize_product_retail_barcode
  before insert or update of retail_barcode on public.products
  for each row execute function public.normalize_product_retail_barcode();

create unique index if not exists products_org_retail_barcode_unique
  on public.products (org_id, retail_barcode)
  where retail_barcode is not null;

notify pgrst, 'reload schema';
commit;
