-- ============================================================================
-- Phase 693: VoIP "اتصال به" wording, plan entitlement & quota corrections,
-- and catalog add-ons (WooCommerce, Telegram, WhatsApp).
-- Additive / idempotent. Never overwrites admin-edited catalog prices.
-- ============================================================================
begin;

-- 1. Update cloud_messaging_pro wording to explicitly say "اتصال به تلفن اینترنتی تحت وب (VoIP)"
update public.saas_plans
set short_description = 'مرکز کامل ارتباطات، اتصال به تلفن اینترنتی (VoIP)، سرنخ‌ها، فعالیت‌ها، کمپین، اتوماسیون و هوش مصنوعی + ۱ پیج اینستاگرام',
    description = 'شامل تمام امکانات پیام‌رسان سازمانی پایه به همراه اتصال به تلفن اینترنتی تحت وب (VoIP)، سرنخ‌های بازاریابی، مدیریت فعالیت‌ها، اتصال کارمندان و تامین‌کنندگان به بات‌ها، کمپین‌های تبلیغاتی، اتوماسیون گردش‌کار و ایجنت‌های هوش مصنوعی.',
    display_features = (
      select coalesce(
        jsonb_agg(
          case
            when jsonb_typeof(elem) = 'object' and (elem ->> 'text') = 'تلفن اینترنتی تحت وب (VoIP) و گزارش تماس‌ها'
              then jsonb_set(elem, '{text}', to_jsonb('اتصال به تلفن اینترنتی تحت وب (VoIP) و گزارش تماس‌ها'::text))
            when jsonb_typeof(elem) = 'string' and (elem #>> '{}') = 'تلفن اینترنتی تحت وب (VoIP) و گزارش تماس‌ها'
              then to_jsonb('اتصال به تلفن اینترنتی تحت وب (VoIP) و گزارش تماس‌ها'::text)
            else elem
          end
          order by ord
        ),
        '[]'::jsonb
      )
      from jsonb_array_elements(
        case when jsonb_typeof(display_features) = 'array' then display_features else '[]'::jsonb end
      ) with ordinality as t(elem, ord)
    ),
    updated_at = now()
where lower(coalesce(code, '')) = 'cloud_messaging_pro';

-- 2. Update cloud_growth bullet to explicitly say "اتصال به تلفن VoIP"
update public.saas_plans
set display_features = (
      select coalesce(
        jsonb_agg(
          case
            when jsonb_typeof(elem) = 'object' and (elem ->> 'text') = 'صندوق اینستاگرام (۱ پیج)، واتساپ، بات‌ها و تلفن VoIP'
              then jsonb_set(elem, '{text}', to_jsonb('صندوق اینستاگرام (۱ پیج)، واتساپ، بات‌ها و اتصال به تلفن VoIP'::text))
            when jsonb_typeof(elem) = 'string' and (elem #>> '{}') = 'صندوق اینستاگرام (۱ پیج)، واتساپ، بات‌ها و تلفن VoIP'
              then to_jsonb('صندوق اینستاگرام (۱ پیج)، واتساپ، بات‌ها و اتصال به تلفن VoIP'::text)
            else elem
          end
          order by ord
        ),
        '[]'::jsonb
      )
      from jsonb_array_elements(
        case when jsonb_typeof(display_features) = 'array' then display_features else '[]'::jsonb end
      ) with ordinality as t(elem, ord)
    ),
    updated_at = now()
where lower(coalesce(code, '')) = 'cloud_growth';

-- 3. Fix missing bot_connections & webhooks quotas on CRM plans (Starter / Growth / Enterprise)
update public.saas_plans
set included_quotas = coalesce(included_quotas, '{}'::jsonb) || case lower(coalesce(code, ''))
      when 'cloud_starter' then jsonb_build_object(
        'bot_connections', greatest(1, coalesce((included_quotas ->> 'bot_connections')::integer, 0))
      )
      when 'cloud_growth' then jsonb_build_object(
        'bot_connections', greatest(3, coalesce((included_quotas ->> 'bot_connections')::integer, 0)),
        'webhooks', greatest(3, coalesce((included_quotas ->> 'webhooks')::integer, 0))
      )
      when 'cloud_enterprise' then jsonb_build_object(
        'bot_connections', greatest(10, coalesce((included_quotas ->> 'bot_connections')::integer, 0)),
        'webhooks', greatest(10, coalesce((included_quotas ->> 'webhooks')::integer, 0))
      )
      else '{}'::jsonb
    end,
    updated_at = now()
where lower(coalesce(code, '')) in ('cloud_starter', 'cloud_growth', 'cloud_enterprise');

-- 4. Fix organization_chart (was missing on Growth) and instructions (was missing on all CRM plans)
update public.saas_plans
set enabled_modules = coalesce(enabled_modules, '{}'::jsonb)
      || '{"organization_chart":true,"instructions":true}'::jsonb,
    enabled_features = coalesce(enabled_features, '{}'::jsonb)
      || '{"organization_chart":true}'::jsonb,
    updated_at = now()
where lower(coalesce(code, '')) in ('cloud_starter', 'cloud_growth', 'cloud_enterprise', 'public_demo_full')
   or coalesce(is_demo_default, false) = true;

-- 5. Enable customer_club & customer_portal on Growth, Enterprise, and Full Demo
update public.saas_plans
set enabled_features = coalesce(enabled_features, '{}'::jsonb)
      || '{"customer_club":true,"customer_portal":true}'::jsonb,
    updated_at = now()
where lower(coalesce(code, '')) in ('cloud_growth', 'cloud_enterprise', 'public_demo_full')
   or coalesce(is_demo_default, false) = true;

-- 6. Enable reservations + reservation_resources + ai_agent:reservation on Enterprise & Full Demo
update public.saas_plans
set enabled_modules = coalesce(enabled_modules, '{}'::jsonb)
      || '{"reservations":true,"reservation_resources":true}'::jsonb,
    enabled_features = coalesce(enabled_features, '{}'::jsonb)
      || jsonb_build_object(
        'reservations', true,
        'ai_agent:reservation', true
      ),
    updated_at = now()
where lower(coalesce(code, '')) in ('cloud_enterprise', 'public_demo_full')
   or coalesce(is_demo_default, false) = true;

-- 7. Update bundle:voip_webphone catalog wording without touching admin-edited price
update public.saas_catalog_items
set title = 'اتصال به تلفن اینترنتی (VoIP)',
    description = 'اتصال به خط و سرور VoIP سازمان، تماس زنده تحت وب (WebPhone) و گزارش‌های تماس',
    updated_at = now()
where lower(coalesce(code, '')) = 'bundle:voip_webphone';

-- 8. Ensure Telegram Bot, WhatsApp, and WordPress/WooCommerce are purchasable add-ons
update public.saas_catalog_items
set title = 'بات اختصاصی تلگرام (رسمی)',
    description = 'اتصال رسمی بات اختصاصی تلگرام به صندوق پیام‌رسانی و گردش‌کارهای سازمان',
    is_active = true,
    is_public = true,
    updated_at = now()
where lower(coalesce(code, '')) = 'bundle:telegram_bot';

insert into public.saas_catalog_items
  (code, title, description, item_kind, entitlement_code, quantity, price_irt,
   billing_cycle, is_active, is_public, sort_order, metadata)
values
  ('bundle:telegram_bot', 'بات اختصاصی تلگرام (رسمی)', 'اتصال رسمی بات اختصاصی تلگرام به صندوق پیام‌رسانی و گردش‌کارهای سازمان', 'bundle', 'bundle:telegram_bot', 1, 350000, 'monthly', true, true, 105,
    jsonb_build_object('included_items', jsonb_build_array(
      jsonb_build_object('item_kind', 'feature', 'entitlement_code', 'telegram_bot', 'quantity', 1)
    ))),
  ('bundle:whatsapp_inbox', 'اتصال به واتساپ (غیررسمی)', 'اتصال غیررسمی خط واتساپ سازمان به صندوق یکپارچه پیام‌رسانی و ارسال خودکار', 'bundle', 'bundle:whatsapp_inbox', 1, 490000, 'monthly', true, true, 125,
    jsonb_build_object('included_items', jsonb_build_array(
      jsonb_build_object('item_kind', 'feature', 'entitlement_code', 'whatsapp_inbox', 'quantity', 1)
    ))),
  ('bundle:wordpress_connection', 'اتصال به وردپرس و ووکامرس', 'همگام‌سازی خودکار محصولات، موجودی، قیمت و سفارش‌ها با فروشگاه وردپرس و ووکامرس', 'bundle', 'bundle:wordpress_connection', 1, 590000, 'monthly', true, true, 192,
    jsonb_build_object('included_items', jsonb_build_array(
      jsonb_build_object('item_kind', 'feature', 'entitlement_code', 'wordpress_connection', 'quantity', 1)
    )))
on conflict (code) do nothing;

notify pgrst, 'reload schema';
commit;
