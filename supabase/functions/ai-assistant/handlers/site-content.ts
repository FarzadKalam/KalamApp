// @ts-nocheck
import { getAgentToneGuidanceFa } from '../../_shared/ai-agent-catalog.ts';
import {
  buildCompactProductPayload,
  buildProductSiteContentSystemPrompt,
  parseBatchProductSuggestions,
  parseSingleProductSuggestion,
  toDbEncodedProductSlug,
  type BulkContentMode,
  type ProductSiteContentSuggestion,
} from '../product-site-content-ai.ts';

export const createSiteContentHandlers = (deps: any) => {
  const {
    json,
    isUuid,
    normalizeId,
    assertProductSiteContentAccess,
    loadProductCategoryLabelsMap,
    loadCompanyContext,
    resolveProviderConfig,
    assertAiUsageAllowed,
    callChatCompletions,
    recordAiUsageLedger,
    restSelect,
    safeRestSelect,
    restInsert,
    restPatch,
  } = deps;

const loadContentAgentRuntime = async (supabaseUrl: string, serviceRoleKey: string, authContext: any) => {
  const [contentAgentRows, companyContext] = await Promise.all([
    restSelect(supabaseUrl, serviceRoleKey, 'org_ai_agent_configs', {
      org_id: `eq.${authContext.orgId}`,
      agent_key: 'eq.instagrammer',
      select: 'agent_key,is_enabled,tone_style,model_override,fast_model_override,policy_json',
      limit: '1',
    }),
    loadCompanyContext(supabaseUrl, serviceRoleKey, authContext),
  ]);
  const agentConfig = contentAgentRows[0] || { agent_key: 'instagrammer', is_enabled: true };
  if (agentConfig?.is_enabled === false) {
    throw Object.assign(new Error('«ایجنت محتوا» در تنظیمات هوش مصنوعی سازمان غیرفعال است.'), { status: 403 });
  }
  const modelOverride = String(agentConfig?.fast_model_override || agentConfig?.model_override || '').trim() || null;
  const providerConfig = await resolveProviderConfig(supabaseUrl, serviceRoleKey, authContext, 'dashboard_chat', {
    modelOverride,
    agentConfig,
  });
  await assertAiUsageAllowed(supabaseUrl, serviceRoleKey, authContext);
  const policyJson = agentConfig?.policy_json && typeof agentConfig.policy_json === 'object' ? agentConfig.policy_json : {};
  return { agentConfig, companyContext, providerConfig, policyJson };
};

const handleListProductSiteContentCandidates = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  await assertProductSiteContentAccess(supabaseUrl, serviceRoleKey, authContext, 'view');
  const connectionId = normalizeId(body?.connectionId);
  const [products, contentRows, labelMap, linkRows] = await Promise.all([
    restSelect(supabaseUrl, serviceRoleKey, 'products', {
      org_id: `eq.${authContext.orgId}`,
      status: 'eq.active',
      select: 'id,name,system_code,manual_code,product_type,category,product_category,goods_subgroup,service_subgroup,main_unit,delivery_time,updated_at',
      order: 'updated_at.desc',
      limit: '600',
    }),
    safeRestSelect(supabaseUrl, serviceRoleKey, 'product_site_content', {
      org_id: `eq.${authContext.orgId}`,
      select: 'product_id,title,short_description,description,slug,seo_title,seo_description,focus_keyword,site_image_url,site_image_alt,status,updated_at',
      limit: '1000',
    }),
    loadProductCategoryLabelsMap(supabaseUrl, serviceRoleKey, authContext.orgId),
    isUuid(connectionId)
      ? safeRestSelect(supabaseUrl, serviceRoleKey, 'external_record_links', {
          org_id: `eq.${authContext.orgId}`,
          connection_id: `eq.${connectionId}`,
          module_key: 'eq.products',
          select: 'local_id,external_id',
          limit: '1000',
        })
      : Promise.resolve([]),
  ]);

  const contentByProduct = new Map<string, any>((contentRows || []).map((r: any) => [String(r.product_id), r]));
  const extByProduct = new Map<string, string>((linkRows || []).map((r: any) => [String(r.local_id), String(r.external_id)]));
  const categoriesSet = new Map<string, string>();

  const list = (products || []).map((prod: any) => {
    const pid = String(prod.id);
    const cat = String(prod.product_category || prod.category || '').trim();
    const sub = String(prod.service_subgroup || prod.goods_subgroup || '').trim();
    const catLabel = labelMap.get(cat) || cat || 'بدون دسته‌بندی';
    const subLabel = labelMap.get(sub) || sub;
    if (cat) categoriesSet.set(cat, catLabel);
    const c = contentByProduct.get(pid) || null;
    const hasDescription = Boolean(String(c?.description || '').trim());
    const hasSeo = Boolean(String(c?.seo_title || '').trim() && String(c?.seo_description || '').trim());
    const hasContent = Boolean(c && (hasDescription || String(c?.short_description || '').trim()));
    return {
      id: pid,
      name: String(prod.name || ''),
      sku: String(prod.manual_code || prod.system_code || '').trim(),
      category: cat,
      categoryLabel: catLabel,
      subgroup: sub,
      subgroupLabel: subLabel,
      mainUnit: String(prod.main_unit || '').trim(),
      deliveryTime: String(prod.delivery_time || '').trim(),
      externalId: extByProduct.get(pid) || null,
      hasContent,
      isComplete: hasDescription && hasSeo,
      contentStatus: c ? String(c.status || 'draft') : 'none',
      content: c ? {
        title: String(c.title || prod.name || ''),
        short_description: String(c.short_description || ''),
        description: String(c.description || ''),
        seo_title: String(c.seo_title || ''),
        seo_description: String(c.seo_description || ''),
        slug: String(c.slug || ''),
        focus_keyword: String(c.focus_keyword || ''),
        site_image_url: String(c.site_image_url || ''),
        site_image_alt: String(c.site_image_alt || ''),
        updated_at: c.updated_at || null,
      } : null,
    };
  });

  const categories = Array.from(categoriesSet.entries()).map(([value, label]) => ({ value, label }));
  return json(200, { success: true, categories, products: list });
};

const handleSuggestProductSiteContent = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  await assertProductSiteContentAccess(supabaseUrl, serviceRoleKey, authContext, 'edit');
  const productId = normalizeId(body?.productId);
  if (!isUuid(productId)) {
    return json(400, { success: false, message: 'شناسهٔ محصول معتبر نیست.' });
  }
  const instruction = String(body?.instruction || '').trim().slice(0, 600);
  const [{ agentConfig, companyContext, providerConfig, policyJson }, prodRows, existingRows, labelMap] = await Promise.all([
    loadContentAgentRuntime(supabaseUrl, serviceRoleKey, authContext),
    restSelect(supabaseUrl, serviceRoleKey, 'products', {
      org_id: `eq.${authContext.orgId}`,
      id: `eq.${productId}`,
      select: 'id,name,product_type,category,product_category,goods_subgroup,service_subgroup,main_unit,delivery_time',
      limit: '1',
    }),
    safeRestSelect(supabaseUrl, serviceRoleKey, 'product_site_content', {
      org_id: `eq.${authContext.orgId}`,
      product_id: `eq.${productId}`,
      select: 'title,short_description,description,seo_title,seo_description,slug,focus_keyword',
      limit: '1',
    }),
    loadProductCategoryLabelsMap(supabaseUrl, serviceRoleKey, authContext.orgId),
  ]);
  const product = prodRows[0];
  if (!product) {
    return json(404, { success: false, message: 'محصول پیدا نشد.' });
  }
  const existing = existingRows[0] || null;
  const orgName = String(companyContext?.trade_name || companyContext?.company_name || 'فروشگاه').trim();
  const toneGuidance = getAgentToneGuidanceFa(agentConfig?.tone_style || 'friendly_warm', String(policyJson?.custom_tone_notes || ''));
  const systemPrompt = buildProductSiteContentSystemPrompt({
    orgName,
    toneGuidance,
    customInstructions: String(policyJson?.custom_instructions || policyJson?.org_custom_notes || ''),
    persona: String(policyJson?.instagram_persona || ''),
    seoGuidelines: String(policyJson?.product_seo_guidelines || ''),
    batchMode: false,
    userInstruction: instruction,
    mode: existing ? 'edit_with_instruction' : 'rewrite_all',
  });
  const compactPayload = buildCompactProductPayload(product, existing, labelMap, Boolean(instruction));
  const aiResult = await callChatCompletions(providerConfig, [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: JSON.stringify({ product: compactPayload }) },
  ], { temperature: 0.35, maxTokens: 1200, timeoutMs: 45_000 });

  const suggestion = parseSingleProductSuggestion(aiResult.content || '', String(product.name || ''));
  if (!suggestion) {
    return json(502, { success: false, message: 'ایجنت محتوا پاسخ ساختاریافته معتبر برنگرداند. دوباره تلاش کنید.' });
  }

  await recordAiUsageLedger(supabaseUrl, serviceRoleKey, authContext, {
    requestId: aiResult.requestId,
    capability: 'dashboard_chat',
    provider: aiResult.provider,
    model: aiResult.model,
    agentKey: 'instagrammer',
    modelCatalog: providerConfig.modelCatalog,
    usageMetadata: aiResult.usageMetadata,
    metadata: { source: 'product_site_content_single', agent_key: 'instagrammer', product_id: productId },
  });

  return json(200, {
    success: true,
    agentKey: 'instagrammer',
    agentTitleFa: 'ایجنت محتوا',
    model: aiResult.model,
    suggestion,
  });
};

const handleBulkGenerateProductSiteContent = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  await assertProductSiteContentAccess(supabaseUrl, serviceRoleKey, authContext, 'edit');
  const rawIds = Array.isArray(body?.productIds) ? body.productIds : [];
  const productIds = [...new Set(rawIds.map((id: any) => normalizeId(id)).filter((id: string) => isUuid(id)))].slice(0, 5);
  if (!productIds.length) {
    return json(400, { success: false, message: 'حداقل یک محصول معتبر انتخاب کنید.' });
  }
  const modeRaw = String(body?.mode || 'fill_missing').trim();
  const mode: BulkContentMode = (modeRaw === 'rewrite_all' || modeRaw === 'edit_with_instruction') ? modeRaw : 'fill_missing';
  const instruction = String(body?.instruction || '').trim().slice(0, 600);

  const [{ agentConfig, companyContext, providerConfig, policyJson }, prodRows, existingRows, labelMap] = await Promise.all([
    loadContentAgentRuntime(supabaseUrl, serviceRoleKey, authContext),
    restSelect(supabaseUrl, serviceRoleKey, 'products', {
      org_id: `eq.${authContext.orgId}`,
      id: `in.(${productIds.join(',')})`,
      select: 'id,name,product_type,category,product_category,goods_subgroup,service_subgroup,main_unit,delivery_time',
      limit: '10',
    }),
    safeRestSelect(supabaseUrl, serviceRoleKey, 'product_site_content', {
      org_id: `eq.${authContext.orgId}`,
      product_id: `in.(${productIds.join(',')})`,
      select: '*',
      limit: '10',
    }),
    loadProductCategoryLabelsMap(supabaseUrl, serviceRoleKey, authContext.orgId),
  ]);

  const existingByProd = new Map<string, any>((existingRows || []).map((r: any) => [String(r.product_id), r]));
  const skipped: string[] = [];
  const targetProducts: any[] = [];
  for (const prod of prodRows || []) {
    const pid = String(prod.id);
    const ex = existingByProd.get(pid);
    if (
      mode === 'fill_missing' &&
      ex &&
      String(ex.description || '').trim() &&
      String(ex.seo_title || '').trim() &&
      String(ex.seo_description || '').trim()
    ) {
      skipped.push(pid);
    } else {
      targetProducts.push(prod);
    }
  }

  if (!targetProducts.length) {
    return json(200, { success: true, agentKey: 'instagrammer', model: providerConfig.model, items: [], skipped, failed: [] });
  }

  const orgName = String(companyContext?.trade_name || companyContext?.company_name || 'فروشگاه').trim();
  const toneGuidance = getAgentToneGuidanceFa(agentConfig?.tone_style || 'friendly_warm', String(policyJson?.custom_tone_notes || ''));
  const systemPrompt = buildProductSiteContentSystemPrompt({
    orgName,
    toneGuidance,
    customInstructions: String(policyJson?.custom_instructions || policyJson?.org_custom_notes || ''),
    persona: String(policyJson?.instagram_persona || ''),
    seoGuidelines: String(policyJson?.product_seo_guidelines || ''),
    batchMode: true,
    userInstruction: instruction,
    mode,
  });

  const compactItems = targetProducts.map((prod) =>
    buildCompactProductPayload(prod, existingByProd.get(String(prod.id)) || null, labelMap, mode === 'edit_with_instruction')
  );
  const aiResult = await callChatCompletions(providerConfig, [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: JSON.stringify({ products: compactItems }) },
  ], { temperature: 0.35, maxTokens: Math.min(3600, targetProducts.length * 750), timeoutMs: 75_000 });

  await recordAiUsageLedger(supabaseUrl, serviceRoleKey, authContext, {
    requestId: aiResult.requestId,
    capability: 'dashboard_chat',
    provider: aiResult.provider,
    model: aiResult.model,
    agentKey: 'instagrammer',
    modelCatalog: providerConfig.modelCatalog,
    usageMetadata: aiResult.usageMetadata,
    metadata: { source: 'product_site_content_bulk', agent_key: 'instagrammer', product_count: targetProducts.length },
  });

  const prodMetaMap = new Map(targetProducts.map((p: any) => [String(p.id), { name: String(p.name || '') }]));
  const parsedMap = parseBatchProductSuggestions(aiResult.content || '', prodMetaMap);

  const items: Array<{ productId: string; suggestion: ProductSiteContentSuggestion; status: 'draft' }> = [];
  const failed: Array<{ productId: string; message: string }> = [];

  for (const prod of targetProducts) {
    const pid = String(prod.id);
    const sug = parsedMap.get(pid);
    if (!sug) {
      failed.push({ productId: pid, message: 'پاسخ این محصول تولید نشد.' });
      continue;
    }
    const ex = existingByProd.get(pid) || null;
    const pickField = (newVal: string | undefined, oldVal: unknown, fallback = '') => {
      const cleanOld = String(oldVal ?? '').trim();
      const cleanNew = String(newVal ?? '').trim();
      if (mode === 'fill_missing' && cleanOld) return cleanOld;
      return cleanNew || cleanOld || fallback;
    };

    const resolvedTitle = pickField(sug.title, ex?.title, String(prod.name || ''));
    const encodedSlug = mode === 'fill_missing' && String(ex?.slug || '').trim()
      ? String(ex.slug).trim()
      : toDbEncodedProductSlug(sug.slug, resolvedTitle || String(prod.name || ''));

    const writePayload = {
      org_id: authContext.orgId,
      product_id: pid,
      title: resolvedTitle,
      short_description: pickField(sug.short_description, ex?.short_description),
      description: pickField(sug.description, ex?.description),
      seo_title: pickField(sug.seo_title, ex?.seo_title),
      seo_description: pickField(sug.seo_description, ex?.seo_description),
      focus_keyword: pickField(sug.focus_keyword, ex?.focus_keyword),
      site_image_url: String(ex?.site_image_url || ''),
      site_image_alt: pickField(sug.site_image_alt, ex?.site_image_alt, resolvedTitle),
      slug: encodedSlug,
      status: 'draft',
      updated_by: authContext.userId,
      updated_at: new Date().toISOString(),
    };

    const upsertRow = async (payloadToSave: typeof writePayload) => {
      if (ex) {
        return await restPatch(supabaseUrl, serviceRoleKey, 'product_site_content', {
          org_id: `eq.${authContext.orgId}`,
          product_id: `eq.${pid}`,
        }, payloadToSave);
      }
      return await restInsert(supabaseUrl, serviceRoleKey, 'product_site_content', [{
        ...payloadToSave,
        created_by: authContext.userId,
      }]);
    };

    try {
      await upsertRow(writePayload);
      items.push({ productId: pid, suggestion: { ...sug, title: resolvedTitle, slug: encodedSlug }, status: 'draft' });
    } catch (err: any) {
      // Retry once with unique product short suffix if slug collided with another product
      try {
        const retrySlug = toDbEncodedProductSlug(sug.slug, resolvedTitle || String(prod.name || ''), pid.slice(0, 6));
        await upsertRow({ ...writePayload, slug: retrySlug });
        items.push({ productId: pid, suggestion: { ...sug, title: resolvedTitle, slug: retrySlug }, status: 'draft' });
      } catch (retryErr: any) {
        failed.push({ productId: pid, message: String(retryErr?.message || err?.message || 'ذخیره پیش‌نویس ناموفق بود.') });
      }
    }
  }

  return json(200, {
    success: true,
    agentKey: 'instagrammer',
    agentTitleFa: 'ایجنت محتوا',
    model: aiResult.model,
    items,
    skipped,
    failed,
  });
};

  return {
    handleListProductSiteContentCandidates,
    handleSuggestProductSiteContent,
    handleBulkGenerateProductSiteContent,
  };
};
