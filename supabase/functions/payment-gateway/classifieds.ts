// @ts-nocheck

export const CLASSIFIEDS_PURPOSE = "classifieds_ad";
export const CLASSIFIEDS_PROVIDER = "kalametaze_classifieds";
export const CLASSIFIEDS_CONNECTION_TYPE = "classifieds_bridge";
export const CLASSIFIEDS_SALE_SOURCE = "نیازمندی‌های کلام تازه";
const ALLOWED_RETURN_HOSTS = new Set([
  "kalametazenews.ir",
  "www.kalametazenews.ir",
  "staging.kalametazenews.ir",
]);

const enc = (value: any) => encodeURIComponent(String(value ?? ""));
const first = (value: any) => (Array.isArray(value) ? value[0] : value);
const trimSlashEnd = (value: string) => String(value || "").replace(/\/+$/, "");

const toLatinDigits = (raw: string) =>
  String(raw || "")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

export const normalizeIranMobile = (raw: any) => {
  let digits = toLatinDigits(String(raw || "")).replace(/[^0-9+]/g, "");
  if (digits.startsWith("+98")) digits = `0${digits.slice(3)}`;
  else if (digits.startsWith("0098")) digits = `0${digits.slice(4)}`;
  else if (digits.startsWith("98") && digits.length === 12) digits = `0${digits.slice(2)}`;
  else if (digits.startsWith("9") && digits.length === 10) digits = `0${digits}`;
  return /^09\d{9}$/.test(digits) ? digits : "";
};

export const normalizeClassifiedsReturnUrl = (raw: any, txId?: string) => {
  const fallback = txId
    ? `https://kalametazenews.ir/niaz/?ad_view=my&kt_pay_tx=${enc(txId)}`
    : "https://kalametazenews.ir/niaz/?ad_view=my";
  const candidate = String(raw || "").trim();
  if (!candidate) return fallback;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" || !ALLOWED_RETURN_HOSTS.has(parsed.hostname.toLowerCase())) {
      return fallback;
    }
    if (txId && !parsed.searchParams.has("kt_pay_tx")) {
      parsed.searchParams.set("kt_pay_tx", String(txId));
    }
    return parsed.toString();
  } catch {
    return fallback;
  }
};

export const buildClassifiedsReturnUrl = (tx: any, status: string) => {
  const base = normalizeClassifiedsReturnUrl(tx?.metadata?.return_url, tx?.id);
  try {
    const parsed = new URL(base);
    parsed.searchParams.set("kt_pay_status", String(status || ""));
    return parsed.toString();
  } catch {
    return base;
  }
};

const timingSafeEqualHex = (a: string, b: string) => {
  const x = String(a || "").trim().toLowerCase();
  const y = String(b || "").trim().toLowerCase();
  if (!x || x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
};

const hmacSha256Hex = async (secret: string, message: string) => {
  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
};

const tehranDateIso = () => {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tehran",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
};

const splitPersianName = (rawName: string) => {
  const clean = String(rawName || "").trim().replace(/\s+/g, " ");
  if (!clean) {
    return { first_name: "کاربر", last_name: "نیازمندی‌ها", full_name: "کاربر نیازمندی‌ها" };
  }
  const parts = clean.split(" ");
  if (parts.length === 1) {
    return { first_name: parts[0].slice(0, 60), last_name: "", full_name: parts[0].slice(0, 120) };
  }
  return {
    first_name: parts[0].slice(0, 60),
    last_name: parts.slice(1).join(" ").slice(0, 80),
    full_name: clean.slice(0, 120),
  };
};

const isUuid = (val: any) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(val || "").trim());

export const getClassifiedsBridgeConfig = async (rest: any, urlBase: string, key: string) => {
  const row = first(
    await rest(
      urlBase,
      key,
      `integration_settings?select=org_id,is_active,settings&connection_type=eq.${CLASSIFIEDS_CONNECTION_TYPE}&provider=eq.${CLASSIFIEDS_PROVIDER}&is_active=is.true&order=updated_at.desc,created_at.desc&limit=1`,
    ),
  );
  if (!row?.org_id || !row?.settings?.shared_secret) return null;
  return {
    org_id: String(row.org_id),
    settings: row.settings || {},
    shared_secret: String(row.settings.shared_secret || "").trim(),
  };
};

export const verifyClassifiedsRequest = async (
  req: Request,
  rawBody: string,
  rest: any,
  urlBase: string,
  key: string,
) => {
  const bridge = await getClassifiedsBridgeConfig(rest, urlBase, key);
  if (!bridge || !bridge.shared_secret) {
    return { ok: false, status: 503, message: "اتصال پرداخت نیازمندی‌ها در کلام‌اپ فعال نشده است." };
  }
  const timestampRaw = String(req.headers.get("x-kt-timestamp") || "").trim();
  const signature = String(req.headers.get("x-kt-signature") || "").trim();
  if (!/^\d{10}$/.test(timestampRaw) || !/^[a-f0-9]{64}$/i.test(signature)) {
    return { ok: false, status: 401, message: "امضای امنیتی درخواست نامعتبر است." };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - Number(timestampRaw)) > 300) {
    return { ok: false, status: 401, message: "زمان درخواست منقضی شده است." };
  }
  const expected = await hmacSha256Hex(bridge.shared_secret, `${timestampRaw}.${rawBody}`);
  if (!timingSafeEqualHex(expected, signature)) {
    return { ok: false, status: 401, message: "امضای امنیتی درخواست تأیید نشد." };
  }
  return { ok: true, bridge };
};

const syncCatalogWithProducts = async (
  rest: any,
  urlBase: string,
  key: string,
  orgId: string,
  rawItems: any[],
) => {
  const synced: Record<string, any> = {};
  const errors: Record<string, string> = {};
  const items = Array.isArray(rawItems) ? rawItems.slice(0, 80) : [];

  for (const item of items) {
    const itemKey = String(item?.key || "").trim().slice(0, 80);
    if (!itemKey) continue;
    const mode = String(item?.sync_mode || "upsert").trim(); // "pull" for existing KalamApp media products, "upsert" for site-owned products
    const productId = isUuid(item?.product_id) ? String(item.product_id) : "";
    const manualCode = String(item?.code || "").trim().slice(0, 80);
    const name = String(item?.name || "").trim().slice(0, 180);
    const priceIrt = Math.max(0, Math.round(Number(item?.price_irt || 0)));
    const priceIrr = priceIrt * 10;

    try {
      if (mode === "pull" && productId) {
        const existing = first(
          await rest(
            urlBase,
            key,
            `products?select=id,system_code,name,sell_price,status,main_unit&id=eq.${enc(productId)}&org_id=eq.${enc(orgId)}&limit=1`,
          ),
        );
        if (!existing?.id) {
          errors[itemKey] = "محصول در تازه سیستم پیدا نشد.";
          continue;
        }
        const sellIrr = Math.max(0, Math.round(Number(existing.sell_price || 0)));
        synced[itemKey] = {
          product_id: String(existing.id),
          system_code: existing.system_code || null,
          name: String(existing.name || name),
          price_irr: sellIrr,
          price_irt: Math.round(sellIrr / 10),
          status: String(existing.status || "active"),
          sync_mode: "pull",
        };
        continue;
      }

      // Upsert site-owned product (matched by explicit product_id or manual_code)
      let existing = null;
      if (productId) {
        existing = first(
          await rest(
            urlBase,
            key,
            `products?select=id,system_code,name,sell_price,status,tags&id=eq.${enc(productId)}&org_id=eq.${enc(orgId)}&limit=1`,
          ),
        );
      }
      if (!existing?.id && manualCode) {
        existing = first(
          await rest(
            urlBase,
            key,
            `products?select=id,system_code,name,sell_price,status,tags&org_id=eq.${enc(orgId)}&manual_code=eq.${enc(manualCode)}&limit=1`,
          ),
        );
      }

      if (existing?.id) {
        const patch: Record<string, any> = {
          sell_price: priceIrr,
          status: item?.enabled === false ? "inactive" : "active",
        };
        if (name) patch.name = name;
        if (manualCode) patch.manual_code = manualCode;
        const [updated] = await rest(
          urlBase,
          key,
          `products?id=eq.${enc(existing.id)}&org_id=eq.${enc(orgId)}`,
          { method: "PATCH", body: JSON.stringify(patch) },
        );
        const row = updated || existing;
        synced[itemKey] = {
          product_id: String(row.id),
          system_code: row.system_code || existing.system_code || null,
          name: String(row.name || name),
          price_irr: priceIrr,
          price_irt: priceIrt,
          status: String(row.status || "active"),
          sync_mode: "upsert",
          created: false,
        };
      } else {
        const [created] = await rest(urlBase, key, "products", {
          method: "POST",
          body: JSON.stringify([
            {
              org_id: orgId,
              manual_code: manualCode || null,
              name: name || itemKey,
              product_type: "service",
              status: item?.enabled === false ? "inactive" : "active",
              main_unit: "نوبت",
              sell_price: priceIrr,
              buy_price: 0,
              tags: ["نیازمندی‌ها", "کلام تازه"],
              description: "ثبت و همگام‌سازی‌شده خودکار از سامانه نیازمندی‌های کلام تازه",
            },
          ]),
        });
        if (!created?.id) throw new Error("ایجاد محصول ناموفق بود.");
        synced[itemKey] = {
          product_id: String(created.id),
          system_code: created.system_code || null,
          name: String(created.name || name),
          price_irr: priceIrr,
          price_irt: priceIrt,
          status: String(created.status || "active"),
          sync_mode: "upsert",
          created: true,
        };
      }
    } catch (err: any) {
      errors[itemKey] = String(err?.message || err).slice(0, 200);
    }
  }

  return { synced, errors, synced_at: new Date().toISOString() };
};

const CUSTOMER_INTEREST_LABEL = "نیازمندی‌های کلام تازه";

const normalizeIsoDate = (raw: any) => {
  const s = toLatinDigits(String(raw || "")).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) return s;
  }
  return null;
};

const findOrCreateCrmCustomer = async (
  rest: any,
  urlBase: string,
  key: string,
  orgId: string,
  meta: Record<string, any>,
) => {
  const phone = normalizeIranMobile(meta?.phone);
  if (!phone) throw new Error("شماره همراه مشتری برای ثبت در CRM معتبر نیست.");
  const withoutZero = phone.slice(1);
  const intl = `+98${withoutZero}`;
  const rawFirst = String(meta?.first_name || "").trim().slice(0, 60);
  const rawLast = String(meta?.last_name || "").trim().slice(0, 80);
  const split = splitPersianName(String(meta?.display_name || [rawFirst, rawLast].filter(Boolean).join(" ")));
  const firstName = rawFirst || split.first_name;
  const lastName = rawLast || split.last_name;
  const fullName = [firstName, lastName].filter(Boolean).join(" ").trim() || split.full_name;
  const province = String(meta?.province_label || "").trim().slice(0, 60) || null;
  const city = String(meta?.city_label || "").trim().slice(0, 60) || null;
  const businessName = String(meta?.business_name || "").trim().slice(0, 120) || null;
  const nationalCodeRaw = toLatinDigits(String(meta?.national_code || "")).replace(/\D/g, "");
  const nationalCode = /^\d{10}$/.test(nationalCodeRaw) ? nationalCodeRaw : null;
  const birthDateRaw = String(meta?.birth_date || "").trim();
  const birthDateIso = normalizeIsoDate(birthDateRaw);

  const filter = `or=(mobile_1.eq.${enc(phone)},mobile_1.eq.${enc(withoutZero)},mobile_1.eq.${enc(intl)},mobile_2.eq.${enc(phone)},phone.eq.${enc(phone)})`;
  const existing = first(
    await rest(
      urlBase,
      key,
      `customers?select=id,system_code,first_name,last_name,full_name,mobile_1,province,city,business_name,national_code,birth_date,tags,customer_interests,notes&org_id=eq.${enc(orgId)}&${filter}&order=created_at.asc&limit=1`,
    ),
  );
  if (existing?.id) {
    const patch: Record<string, any> = {};
    const existingTags = Array.isArray(existing.tags) ? existing.tags : [];
    if (!existingTags.includes("نیازمندی‌ها")) {
      patch.tags = [...existingTags, "نیازمندی‌ها"];
    }
    const existingInterests = Array.isArray(existing.customer_interests) ? existing.customer_interests : [];
    if (!existingInterests.includes(CUSTOMER_INTEREST_LABEL)) {
      patch.customer_interests = [...existingInterests, CUSTOMER_INTEREST_LABEL];
    }
    if (!existing.province && province) patch.province = province;
    if (!existing.city && city) patch.city = city;
    if (!existing.business_name && businessName) patch.business_name = businessName;
    if (!existing.national_code && nationalCode) patch.national_code = nationalCode;
    if (!existing.birth_date && birthDateIso) patch.birth_date = birthDateIso;
    if (!existing.first_name && firstName && firstName !== "کاربر") patch.first_name = firstName;
    if (!existing.last_name && lastName && lastName !== "نیازمندی‌ها") patch.last_name = lastName;
    if (Object.keys(patch).length > 0) {
      await rest(urlBase, key, `customers?id=eq.${enc(existing.id)}&org_id=eq.${enc(orgId)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      }).catch(() => null);
    }
    return { id: String(existing.id), system_code: existing.system_code || null, created: false };
  }

  const notesParts = ["ثبت‌شده خودکار پس از پرداخت موفق آگهی در نیازمندی‌های کلام تازه"];
  if (birthDateRaw && !birthDateIso) notesParts.push(`تاریخ تولد: ${birthDateRaw.slice(0, 20)}`);
  const [created] = await rest(urlBase, key, "customers", {
    method: "POST",
    body: JSON.stringify([
      {
        org_id: orgId,
        first_name: firstName,
        last_name: lastName,
        full_name: fullName,
        mobile_1: phone,
        province,
        city,
        business_name: businessName,
        national_code: nationalCode,
        birth_date: birthDateIso,
        lead_source: CLASSIFIEDS_SALE_SOURCE,
        tags: ["نیازمندی‌ها"],
        customer_interests: [CUSTOMER_INTEREST_LABEL],
        notes: notesParts.join(" | "),
        person_type: "real",
      },
    ]),
  });
  if (!created?.id) throw new Error("ایجاد مشتری در CRM کلام‌اپ ناموفق بود.");
  return { id: String(created.id), system_code: created.system_code || null, created: true };
};

export const formatCrmSyncState = (tx: any) => {
  const sync = tx?.metadata?.crm_sync;
  if (sync && typeof sync === "object") {
    return {
      status: String(sync.status || "pending"),
      customer_id: sync.customer_id || null,
      customer_system_code: sync.customer_system_code || null,
      customer_created: Boolean(sync.customer_created),
      invoice_id: sync.invoice_id || null,
      invoice_system_code: sync.invoice_system_code || null,
      synced_at: sync.synced_at || null,
      attempted_at: sync.attempted_at || null,
      error: sync.error || null,
    };
  }
  return {
    status: ["verified", "paid"].includes(String(tx?.status || "").toLowerCase()) ? "pending" : "waiting_payment",
    customer_id: null,
    customer_system_code: null,
    customer_created: false,
    invoice_id: null,
    invoice_system_code: null,
    synced_at: null,
    attempted_at: null,
    error: null,
  };
};

const normalizeOrderItems = (rawItems: any[], fallbackLabel: string, fallbackIrr: number, txId: string, adId: number, adTitle: string) => {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    const k = `kt-ad-item-${txId}`;
    return [
      {
        key: k,
        row_key: k,
        item_kind: "service",
        product_id: null,
        product_name: fallbackLabel,
        selected_product_name: fallbackLabel,
        quantity: 1,
        unit_price: fallbackIrr,
        total_price: fallbackIrr,
        discount: 0,
        discount_type: "amount",
        vat: 0,
        vat_type: "percent",
        main_unit: "نوبت",
        dimension_count: 1,
        description: `آگهی #${adId || "—"} - ${adTitle}`,
      },
    ];
  }
  return rawItems.map((it: any, idx: number) => {
    const qty = Math.max(1, Math.round(Number(it?.qty || 1)));
    const unitIrr = Math.max(0, Math.round(Number(it?.unit_price_irt || 0) * 10));
    const totalIrr = unitIrr * qty;
    const label = String(it?.label || it?.name || fallbackLabel).trim().slice(0, 180);
    const k = `kt-ad-item-${txId}-${idx}`;
    return {
      key: k,
      row_key: k,
      item_kind: "service",
      product_id: isUuid(it?.product_id) ? String(it.product_id) : null,
      product_name: label,
      selected_product_name: label,
      quantity: qty,
      unit_price: unitIrr,
      total_price: totalIrr,
      discount: 0,
      discount_type: "amount",
      vat: 0,
      vat_type: "percent",
      main_unit: "نوبت",
      dimension_count: 1,
      description: `آگهی #${adId || "—"} - ${adTitle}`,
    };
  });
};

export const syncClassifiedsTransactionToCrm = async (
  rest: any,
  urlBase: string,
  key: string,
  tx: any,
) => {
  if (!tx?.id || String(tx.purpose || "") !== CLASSIFIEDS_PURPOSE) {
    return formatCrmSyncState(tx);
  }
  if (!["verified", "paid"].includes(String(tx.status || "").toLowerCase())) {
    return formatCrmSyncState(tx);
  }

  const orgId = String(tx.org_id || "").trim();
  const meta = tx.metadata && typeof tx.metadata === "object" ? tx.metadata : {};
  const legacyKey = `KT-AD-TX-${tx.id}`;
  const currency = String(tx.currency || "IRR").toUpperCase() === "IRT" ? "IRT" : "IRR";
  const amountIrr = Math.round(currency === "IRT" ? Number(tx.amount || 0) * 10 : Number(tx.amount || 0));
  const discountIrr = Math.max(0, Math.round(Number(meta?.discount_irt || 0) * 10));
  const attemptedAt = new Date().toISOString();

  const patchSync = async (syncState: Record<string, any>) => {
    await rest(urlBase, key, `payment_transactions?id=eq.${enc(tx.id)}`, {
      method: "PATCH",
      body: JSON.stringify({
        metadata: {
          ...meta,
          crm_sync: syncState,
        },
      }),
    }).catch(() => null);
    return syncState;
  };

  try {
    // 1. Idempotency check
    const existingInvoice = first(
      await rest(
        urlBase,
        key,
        `invoices?select=id,system_code,customer_id,status&org_id=eq.${enc(orgId)}&legacy_invoice_number=eq.${enc(legacyKey)}&limit=1`,
      ),
    );
    if (existingInvoice?.id) {
      let customerCode = meta?.crm_sync?.customer_system_code || null;
      if (!customerCode && existingInvoice.customer_id) {
        const c = first(
          await rest(
            urlBase,
            key,
            `customers?select=system_code&id=eq.${enc(existingInvoice.customer_id)}&limit=1`,
          ).catch(() => []),
        );
        customerCode = c?.system_code || null;
      }
      return await patchSync({
        status: "synced",
        customer_id: String(existingInvoice.customer_id || meta?.crm_sync?.customer_id || ""),
        customer_system_code: customerCode,
        customer_created: Boolean(meta?.crm_sync?.customer_created),
        invoice_id: String(existingInvoice.id),
        invoice_system_code: existingInvoice.system_code || null,
        synced_at: meta?.crm_sync?.synced_at || attemptedAt,
        attempted_at: attemptedAt,
        error: null,
      });
    }

    // 2. Find or create paying customer in CRM
    const customer = await findOrCreateCrmCustomer(rest, urlBase, key, orgId, meta);

    // 3. Create finalized/settled invoice with real linked product items and bundle discount
    const today = tehranDateIso();
    const adId = Number(meta?.ad_id || 0);
    const adTitle = String(meta?.ad_title || `آگهی #${adId}`).trim().slice(0, 120);
    const categoryLabel = String(meta?.category_label || "نیازمندی‌ها").trim().slice(0, 80);
    const cityLabel = String(meta?.city_label || "").trim().slice(0, 60) || null;
    const refId = String(tx.ref_id || "").trim();
    const payKey = `kt-ad-pay-${tx.id}`;
    const productName = `هزینه ثبت آگهی نیازمندی‌ها - ${categoryLabel}`;
    const invoiceItems = normalizeOrderItems(meta?.items, productName, amountIrr + discountIrr, tx.id, adId, adTitle);
    const orderTypeLabel =
      meta?.order_type === "upgrade"
        ? "ارتقا/تبلیغ آگهی"
        : meta?.order_type === "renew"
          ? "تمدید آگهی"
          : meta?.order_type === "bump"
            ? "نردبان آگهی"
            : "ثبت آگهی";

    const descriptionParts = [
      `ثبت خودکار (${orderTypeLabel}) پس از پرداخت آنلاین در نیازمندی‌های کلام تازه`,
      adId ? `شناسه آگهی: #${adId}` : "",
      cityLabel ? `شهر: ${cityLabel}` : "",
      meta?.discount_percent ? `تخفیف ترکیبی رسانه: ${meta.discount_percent}%` : "",
      refId ? `کد پیگیری زرین‌پال: ${refId}` : "",
      `شناسه تراکنش: ${tx.id}`,
    ].filter(Boolean);

    const tags = ["نیازمندی‌ها", "پرداخت آنلاین"];
    if (Array.isArray(meta?.items) && meta.items.some((i: any) => String(i?.group || "") === "media")) {
      tags.push("تبلیغ فضای مجازی");
    }

    const [invoice] = await rest(urlBase, key, "invoices", {
      method: "POST",
      body: JSON.stringify([
        {
          org_id: orgId,
          customer_id: customer.id,
          name: `${orderTypeLabel}: ${adTitle}`.slice(0, 180),
          invoice_date: today,
          status: "settled",
          sale_source: CLASSIFIEDS_SALE_SOURCE,
          legacy_invoice_number: legacyKey,
          legacy_source: CLASSIFIEDS_PROVIDER,
          city: cityLabel,
          customer_city: cityLabel,
          description: descriptionParts.join(" | "),
          tags,
          global_discount_type: "amount",
          global_discount_value: discountIrr,
          invoiceItems,
          payments: [
            {
              key: payKey,
              row_key: payKey,
              date: today,
              amount: amountIrr,
              status: "received",
              payment_type: "online",
              description: refId
                ? `پرداخت آنلاین زرین‌پال (آگهی نیازمندی‌ها) - کد پیگیری: ${refId}`
                : "پرداخت آنلاین زرین‌پال (آگهی نیازمندی‌ها)",
              tags: ["زرین‌پال", "نیازمندی‌ها"],
              source: "zarinpal",
              ref_id: refId || null,
              payment_transaction_id: tx.id,
            },
          ],
        },
      ]),
    });

    if (!invoice?.id) throw new Error("ثبت فاکتور نهایی در CRM کلام‌اپ ناموفق بود.");

    return await patchSync({
      status: "synced",
      customer_id: customer.id,
      customer_system_code: customer.system_code,
      customer_created: customer.created,
      invoice_id: String(invoice.id),
      invoice_system_code: invoice.system_code || null,
      synced_at: new Date().toISOString(),
      attempted_at: attemptedAt,
      error: null,
    });
  } catch (err: any) {
    return await patchSync({
      status: "failed",
      customer_id: meta?.crm_sync?.customer_id || null,
      customer_system_code: meta?.crm_sync?.customer_system_code || null,
      customer_created: Boolean(meta?.crm_sync?.customer_created),
      invoice_id: meta?.crm_sync?.invoice_id || null,
      invoice_system_code: meta?.crm_sync?.invoice_system_code || null,
      synced_at: null,
      attempted_at: attemptedAt,
      error: String(err?.message || err).slice(0, 300),
    });
  }
};

export const buildClassifiedsResultHtml = (tx: any, status: string, crmSync?: any) => {
  const isSuccess = status === "success";
  const isCancelled = status === "cancelled";
  const returnUrl = buildClassifiedsReturnUrl(tx, status);
  const amountIrr = Math.round(
    String(tx?.currency || "IRR").toUpperCase() === "IRT"
      ? Number(tx?.amount || 0) * 10
      : Number(tx?.amount || 0),
  );
  const amountIrt = Math.round(amountIrr / 10);
  const refId = String(tx?.ref_id || "").trim();
  const invCode = String(crmSync?.invoice_system_code || tx?.metadata?.crm_sync?.invoice_system_code || "").trim();
  const title = isSuccess
    ? "پرداخت شما با موفقیت انجام شد"
    : isCancelled
      ? "پرداخت لغو شد"
      : "پرداخت تأیید نشد";
  const desc = isSuccess
    ? "هزینهٔ آگهی با موفقیت پرداخت و فاکتور شما در سیستم مالی ثبت شد. اکنون به پنل نیازمندی‌ها برگردید."
    : isCancelled
      ? "پرداخت توسط شما لغو شد. آگهی شما همچنان در پنل نیازمندی‌ها ذخیره است و می‌توانید هر زمان دوباره پرداخت کنید."
      : "اگر مبلغی از حساب شما کسر شده است، طی ۷۲ ساعت به حساب شما برمی‌گردد. می‌توانید از پنل نیازمندی‌ها وضعیت را بررسی کنید.";
  const escHtml = (s: string) => String(s || "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const icon = isSuccess ? "✓" : "✕";
  const accent = isSuccess ? "#059669" : "#b91c1c";
  const softBg = isSuccess ? "#ecfdf5" : "#fef2f2";
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(title)} | نیازمندی‌های کلام تازه</title>
<style>
body{font-family:Tahoma,system-ui,sans-serif;background:linear-gradient(180deg,#f8fafc,#eef2f7);color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:18px}
.card{background:#fff;border-radius:20px;max-width:460px;width:100%;padding:32px 24px;text-align:center;box-shadow:0 16px 40px rgba(15,23,42,.10);border:1px solid #e2e8f0}
.icon{width:76px;height:76px;border-radius:999px;background:${softBg};color:${accent};font-size:38px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;margin-bottom:16px}
h1{margin:0 0 10px;font-size:20px;color:#0f172a}
p{margin:0;color:#475569;font-size:14px;line-height:1.9}
.meta{margin:20px 0 0;background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:14px 16px;text-align:right;font-size:13.5px}
.row{display:flex;justify-content:space-between;gap:12px;padding:5px 0}
.row span{color:#64748b}
.row b{color:#0f172a}
.btn{display:inline-block;margin-top:22px;padding:13px 26px;border-radius:12px;background:#b82840;color:#fff;text-decoration:none;font-weight:700;font-size:15px}
small{display:block;margin-top:12px;color:#94a3b8;font-size:12px}
</style>
</head>
<body>
<div class="card">
  <div class="icon">${icon}</div>
  <h1>${escHtml(title)}</h1>
  <p>${escHtml(desc)}</p>
  <div class="meta">
    <div class="row"><span>مبلغ</span><b>${amountIrt.toLocaleString("fa-IR")} تومان</b></div>
    ${refId ? `<div class="row"><span>کد پیگیری بانکی</span><b dir="ltr">${escHtml(refId)}</b></div>` : ""}
    ${invCode ? `<div class="row"><span>شماره فاکتور</span><b dir="ltr">${escHtml(invCode)}</b></div>` : ""}
  </div>
  <a class="btn" href="${escHtml(returnUrl)}">بازگشت به پنل نیازمندی‌ها</a>
  <small>تا چند ثانیهٔ دیگر به‌صورت خودکار به پنل نیازمندی‌ها منتقل می‌شوید…</small>
</div>
<script>setTimeout(function(){window.location.replace(${JSON.stringify(returnUrl)});},3500);</script>
</body>
</html>`;
};

export const buildPaymentLaunchHtml = (paymentUrl: string, txId: string) => {
  const safeUrl = String(paymentUrl || "").trim();
  const escaped = safeUrl.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="origin">
<title>در حال انتقال به درگاه پرداخت زرین‌پال…</title>
<style>
body{font-family:Tahoma,system-ui,sans-serif;background:#f8fafc;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px;text-align:center}
.box{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px 24px;max-width:420px;width:100%;box-shadow:0 8px 30px rgba(15,23,42,.08)}
.btn{display:inline-block;margin-top:16px;padding:12px 22px;background:#b82840;color:#fff;text-decoration:none;border-radius:10px;font-weight:700}
small{display:block;margin-top:10px;color:#64748b;font-size:12px}
</style>
</head>
<body>
<div class="box">
  <h2 style="margin:0 0 8px;font-size:18px">در حال انتقال امن به درگاه زرین‌پال…</h2>
  <p style="margin:0;color:#475569;font-size:14px;line-height:1.8">لطفاً چند لحظه صبر کنید. در صورت عدم انتقال خودکار، روی دکمهٔ زیر بزنید.</p>
  <a class="btn" rel="opener" href="${escaped}">ورود به صفحه پرداخت زرین‌پال</a>
  <small dir="ltr">${String(txId || "").replace(/[^0-9a-f-]/gi, "")}</small>
</div>
<script>setTimeout(function(){window.location.replace(${JSON.stringify(safeUrl)});},80);</script>
</body>
</html>`;
};

export const handleClassifiedsLaunch = async (
  urlBase: string,
  key: string,
  txId: string,
) => {
  const cleanId = String(txId || "").trim();
  if (!isUuid(cleanId)) {
    return new Response("شناسهٔ تراکنش معتبر نیست.", { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  const tx = first(
    await restLaunchHelper(
      urlBase,
      key,
      `payment_transactions?select=id,purpose,status,start_url&id=eq.${enc(cleanId)}&purpose=eq.${CLASSIFIEDS_PURPOSE}&limit=1`,
    ),
  );
  const startUrl = String(tx?.start_url || "").trim();
  if (!tx?.id || !startUrl || !/^https:\/\/(?:payment|sandbox)\.zarinpal\.com\/pg\/StartPay\//i.test(startUrl)) {
    return new Response("لینک درگاه پرداخت معتبر یا فعال نیست.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  return new Response(buildPaymentLaunchHtml(startUrl, tx.id), {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Referrer-Policy": "origin",
      "Cache-Control": "no-store, no-cache, must-revalidate",
    },
  });
};

const restLaunchHelper = async (urlBase: string, key: string, path: string) => {
  const res = await fetch(`${trimSlashEnd(urlBase)}/rest/v1/${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
  });
  return res.ok ? await res.json().catch(() => []) : [];
};

export const handleClassifiedsAction = async ({
  action,
  req,
  rawBody,
  body,
  urlBase,
  key,
  centralMerchantId,
  rest,
  json,
  getGatewaySettingsForOrg,
  normalizeGatewayScope,
  resolveGatewayMerchantId,
  zarinpalRequest,
  zarinpalBase,
}: any) => {
  const auth = await verifyClassifiedsRequest(req, rawBody, rest, urlBase, key);
  if (!auth.ok) return json(auth.status, { success: false, message: auth.message });
  const { bridge } = auth;
  const orgId = bridge.org_id;
  const gatewaySettings = await getGatewaySettingsForOrg(urlBase, key, orgId);
  const gatewayScope = normalizeGatewayScope(gatewaySettings.gateway_scope);
  const merchantId = resolveGatewayMerchantId(gatewayScope, gatewaySettings, centralMerchantId);
  const mode = String(bridge.settings?.mode || gatewaySettings.mode || "production") === "sandbox"
    ? "sandbox"
    : "production";

  if (action === "classifieds_ping") {
    return json(200, {
      success: true,
      org_id: orgId,
      gateway_ready: Boolean(merchantId),
      mode,
      payment_domain: trimSlashEnd(String(bridge.settings?.payment_domain || gatewaySettings.payment_domain || "https://tazesystem.ir")),
      callback_path: String(bridge.settings?.callback_path || gatewaySettings.callback_path || "/payment/callback"),
    });
  }

  if (action === "sync_classifieds_catalog") {
    const result = await syncCatalogWithProducts(rest, urlBase, key, orgId, body?.items || []);
    return json(200, {
      success: true,
      org_id: orgId,
      ...result,
    });
  }

  if (action === "create_classifieds_payment") {
    if (!merchantId) {
      return json(503, { success: false, message: "Merchant ID درگاه زرین‌پال در کلام‌اپ تنظیم نشده است." });
    }
    const adId = Math.floor(Number(body?.ad_id || 0));
    const amountIrt = Math.round(Number(body?.amount_irt || 0));
    const discountIrt = Math.max(0, Math.round(Number(body?.discount_irt || 0)));
    const discountPercent = Math.max(0, Math.min(90, Math.round(Number(body?.discount_percent || 0))));
    const orderType = ["ad_submit", "upgrade", "renew", "bump"].includes(String(body?.order_type || ""))
      ? String(body.order_type)
      : "ad_submit";
    const phone = normalizeIranMobile(body?.phone);
    if (!adId || adId < 1 || !Number.isFinite(amountIrt) || amountIrt < 1000 || amountIrt > 999999999 || !phone) {
      return json(400, { success: false, message: "اطلاعات آگهی، مبلغ (حداقل ۱٬۰۰۰ تومان) یا شمارهٔ همراه معتبر نیست." });
    }

    const sanitizedItems = Array.isArray(body?.items)
      ? body.items.slice(0, 30).map((it: any) => ({
          key: String(it?.key || "").trim().slice(0, 60),
          code: String(it?.code || "").trim().slice(0, 80),
          product_id: isUuid(it?.product_id) ? String(it.product_id) : null,
          label: String(it?.label || "").trim().slice(0, 180),
          group: String(it?.group || "base").trim().slice(0, 30),
          unit_price_irt: Math.max(0, Math.round(Number(it?.unit_price_irt || 0))),
          qty: Math.max(1, Math.min(20, Math.round(Number(it?.qty || 1)))),
          days: Math.max(0, Math.min(365, Math.round(Number(it?.days || 0)))),
        })).filter((it: any) => it.unit_price_irt > 0 && it.label)
      : [];

    if (sanitizedItems.length > 0) {
      const subtotalIrt = sanitizedItems.reduce((sum: number, it: any) => sum + it.unit_price_irt * it.qty, 0);
      if (Math.max(0, subtotalIrt - discountIrt) !== amountIrt) {
        return json(400, { success: false, message: "جمع اقلام سفارش و تخفیف با مبلغ نهایی مطابقت ندارد." });
      }
    }

    const amountIrr = amountIrt * 10;
    const adTitle = String(body?.ad_title || `آگهی #${adId}`).trim().slice(0, 120);
    const categorySlug = String(body?.category || "").trim().slice(0, 60);
    const categoryLabel = String(body?.category_label || "نیازمندی‌ها").trim().slice(0, 80);
    const provinceLabel = String(body?.province_label || "").trim().slice(0, 60);
    const cityLabel = String(body?.city_label || "").trim().slice(0, 60);
    const firstName = String(body?.first_name || "").trim().slice(0, 60);
    const lastName = String(body?.last_name || "").trim().slice(0, 80);
    const displayName = String(body?.display_name || [firstName, lastName].filter(Boolean).join(" ")).trim().slice(0, 100);
    const businessName = String(body?.business_name || "").trim().slice(0, 120);
    const nationalCode = toLatinDigits(String(body?.national_code || "")).replace(/\D/g, "").slice(0, 10);
    const birthDate = String(body?.birth_date || "").trim().slice(0, 20);
    const returnUrl = normalizeClassifiedsReturnUrl(body?.return_url);
    const paymentDomain = trimSlashEnd(String(bridge.settings?.payment_domain || gatewaySettings.payment_domain || "https://tazesystem.ir"));
    const callbackPath = String(bridge.settings?.callback_path || gatewaySettings.callback_path || "/payment/callback").trim();
    const normPath = callbackPath.startsWith("/") ? callbackPath : `/${callbackPath}`;

    const itemSig = sanitizedItems.map((it: any) => `${it.key}:${it.qty}:${it.unit_price_irt}`).sort().join("|");
    // Reuse an active redirected transaction created within the last 10 minutes for exact same order
    const cutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const recent = first(
      await rest(
        urlBase,
        key,
        `payment_transactions?select=id,status,amount,currency,start_url,metadata&org_id=eq.${enc(orgId)}&purpose=eq.${CLASSIFIEDS_PURPOSE}&status=eq.redirected&amount=eq.${enc(amountIrr)}&metadata->>ad_id=eq.${enc(String(adId))}&metadata->>order_type=eq.${enc(orderType)}&metadata->>item_sig=eq.${enc(itemSig)}&created_at=gte.${enc(cutoff)}&order=created_at.desc&limit=1`,
      ).catch(() => []),
    );
    if (recent?.id && recent?.start_url) {
      return json(200, {
        success: true,
        reused: true,
        transaction_id: recent.id,
        payment_url: recent.start_url,
        launch_url: `https://api.tazesystem.ir/functions/v1/payment-gateway?go=${enc(recent.id)}`,
        amount_irt: amountIrt,
        amount_irr: amountIrr,
        mode,
      });
    }

    const description = `پرداخت نیازمندی‌های کلام تازه (آگهی #${adId} - ${categoryLabel})`.slice(0, 220);
    const [tx] = await rest(urlBase, key, "payment_transactions", {
      method: "POST",
      body: JSON.stringify([
        {
          org_id: orgId,
          gateway_scope: gatewayScope,
          provider: "zarinpal",
          purpose: CLASSIFIEDS_PURPOSE,
          module_id: "classifieds",
          record_id: null,
          amount: amountIrr,
          currency: "IRR",
          status: "pending",
          callback_url: "",
          description,
          metadata: {
            ad_id: adId,
            ad_title: adTitle,
            order_type: orderType,
            item_sig: itemSig,
            items: sanitizedItems,
            discount_irt: discountIrt,
            discount_percent: discountPercent,
            category: categorySlug,
            category_label: categoryLabel,
            province_label: provinceLabel,
            city_label: cityLabel,
            phone,
            first_name: firstName,
            last_name: lastName,
            display_name: displayName,
            business_name: businessName,
            national_code: nationalCode,
            birth_date: birthDate,
            amount_irt: amountIrt,
            amount_irr: amountIrr,
            return_url: returnUrl,
            mode,
            source: CLASSIFIEDS_PROVIDER,
            crm_sync: { status: "waiting_payment" },
          },
        },
      ]),
    });

    const callbackUrl = `${paymentDomain}${normPath}?tx=${enc(tx.id)}`;
    const reqPayload = {
      amount: amountIrr,
      currency: "IRR",
      callback_url: callbackUrl,
      description,
      metadata: { order_id: tx.id, mobile: phone, purpose: CLASSIFIEDS_PURPOSE },
    };
    try {
      const zp = await zarinpalRequest(merchantId, mode, reqPayload);
      const authority = String(zp?.data?.authority || "").trim();
      if (Number(zp?.data?.code) !== 100 || !authority) {
        throw new Error(zp?.errors?.message || "زرین‌پال درخواست پرداخت آگهی را نپذیرفت.");
      }
      const paymentUrl = `${zarinpalBase(mode)}/pg/StartPay/${authority}`;
      await rest(urlBase, key, `payment_transactions?id=eq.${enc(tx.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "redirected",
          authority,
          callback_url: callbackUrl,
          start_url: paymentUrl,
          request_payload: zp,
        }),
      });
      return json(200, {
        success: true,
        transaction_id: tx.id,
        payment_url: paymentUrl,
        launch_url: `https://api.tazesystem.ir/functions/v1/payment-gateway?go=${enc(tx.id)}`,
        amount_irt: amountIrt,
        amount_irr: amountIrr,
        mode,
      });
    } catch (err: any) {
      await rest(urlBase, key, `payment_transactions?id=eq.${enc(tx.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "failed",
          callback_url: callbackUrl,
          request_payload: reqPayload,
          error_message: String(err?.message || err),
        }),
      }).catch(() => null);
      throw err;
    }
  }

  if (action === "get_classifieds_payment_status" || action === "sync_classifieds_crm") {
    const txId = String(body?.transaction_id || body?.tx || "").trim();
    if (!isUuid(txId)) {
      return json(400, { success: false, message: "شناسهٔ تراکنش معتبر نیست." });
    }
    const tx = first(
      await rest(
        urlBase,
        key,
        `payment_transactions?select=*&id=eq.${enc(txId)}&org_id=eq.${enc(orgId)}&purpose=eq.${CLASSIFIEDS_PURPOSE}&limit=1`,
      ),
    );
    if (!tx) {
      return json(404, { success: false, message: "تراکنش آگهی پیدا نشد." });
    }
    const paid = ["verified", "paid"].includes(String(tx.status || "").toLowerCase());
    let crmSync = formatCrmSyncState(tx);
    if (action === "sync_classifieds_crm" && paid && crmSync.status !== "synced") {
      crmSync = await syncClassifiedsTransactionToCrm(rest, urlBase, key, tx);
    }
    const amountIrr = Math.round(
      String(tx.currency || "IRR").toUpperCase() === "IRT"
        ? Number(tx.amount || 0) * 10
        : Number(tx.amount || 0),
    );
    return json(200, {
      success: true,
      transaction_id: tx.id,
      ad_id: Number(tx?.metadata?.ad_id || 0),
      order_type: String(tx?.metadata?.order_type || "ad_submit"),
      items: Array.isArray(tx?.metadata?.items) ? tx.metadata.items : [],
      discount_irt: Number(tx?.metadata?.discount_irt || 0),
      discount_percent: Number(tx?.metadata?.discount_percent || 0),
      status: String(tx.status || ""),
      paid,
      amount_irr: amountIrr,
      amount_irt: Math.round(amountIrr / 10),
      ref_id: tx.ref_id ? String(tx.ref_id) : null,
      paid_at: tx.paid_at || null,
      verified_at: tx.verified_at || null,
      crm_sync: crmSync,
      error_message: tx.error_message || null,
    });
  }

  return json(400, { success: false, message: "عملیات نیازمندی‌ها معتبر نیست." });
};
