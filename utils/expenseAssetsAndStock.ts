import type { SupabaseClient } from '@supabase/supabase-js';
import { applyInventoryDeltas, syncMultipleProductsStock } from './inventoryTransactions';

export type ExpenseNature = 'regular' | 'asset_purchase' | 'org_usage';
export type AssetRegistrationMode = 'single' | 'per_unit';

export interface ExpenseAssetUnitInput {
  unit_index?: number;
  name?: string | null;
  asset_tag_code?: string | null;
  image_url?: string | null;
  storage_location?: string | null;
  notes?: string | null;
}

export const resolveExpenseNature = (row: any): ExpenseNature => {
  const raw = String(row?.expense_nature || '').trim();
  if (raw === 'asset_purchase' || raw === 'org_usage' || raw === 'regular') return raw;
  if (row?.is_asset === true) return 'asset_purchase';
  return 'regular';
};

export const buildStableExpenseRowKey = (row: any, index: number): string => {
  const explicit = String(row?.row_key || row?.id || row?.key || '').trim();
  return explicit || `row_${index}`;
};

const toNum = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const computeExpenseItemFinancials = (row: any) => {
  const nature = resolveExpenseNature(row);
  const quantity = Math.max(0, toNum(row?.quantity || 1) || 1);
  if (nature === 'org_usage') {
    const buyUnit = Math.max(0, toNum(row?.buy_unit_price));
    const sellUnit = Math.max(0, toNum(row?.sell_unit_price));
    const buyTotal = Math.round(buyUnit * quantity * 100) / 100;
    const sellTotal = Math.round(sellUnit * quantity * 100) / 100;
    const hasManualTotal = row?.total_price_manual === true && row?.total_price !== undefined && row?.total_price !== null;
    const finalTotal = hasManualTotal ? Math.max(0, toNum(row.total_price)) : buyTotal;
    return {
      ...row,
      expense_nature: nature,
      buy_total_price: buyTotal,
      sell_total_price: sellTotal,
      unit_price: buyUnit,
      total_price: finalTotal,
    };
  }
  const unitPrice = Math.max(0, toNum(row?.unit_price));
  return {
    ...row,
    expense_nature: nature,
    total_price: Math.round(unitPrice * quantity * 100) / 100,
  };
};

export const syncExpenseAssetRows = async ({
  supabase,
  expenseDocumentId,
  expenseTitle,
  expenseItems,
  orgId,
  userId,
}: {
  supabase: SupabaseClient;
  expenseDocumentId: string;
  expenseTitle?: string | null;
  expenseItems: any[];
  orgId?: string | null;
  userId?: string | null;
}): Promise<{ created: number; updated: number }> => {
  if (!expenseDocumentId) return { created: 0, updated: 0 };

  const rows = Array.isArray(expenseItems) ? expenseItems : [];
  const desiredRecords: Array<{
    rowKey: string;
    unitIndex: number;
    name: string;
    asset_tag_code: string | null;
    image_url: string | null;
    storage_location: string | null;
    notes: string | null;
    metadata: Record<string, any>;
  }> = [];

  rows.forEach((row, index) => {
    if (resolveExpenseNature(row) !== 'asset_purchase') return;
    const rowKey = buildStableExpenseRowKey(row, index);
    const baseName = String(row?.description || expenseTitle || 'مال خریداری‌شده').trim();
    const qty = Math.max(1, Math.floor(toNum(row?.quantity) || 1));
    const mode: AssetRegistrationMode =
      qty > 1 && String(row?.asset_registration_mode || '') === 'per_unit'
        ? 'per_unit'
        : 'single';

    if (mode === 'per_unit') {
      const units: ExpenseAssetUnitInput[] = Array.isArray(row?.asset_units) ? row.asset_units : [];
      for (let unitIdx = 1; unitIdx <= qty; unitIdx += 1) {
        const unit = units.find((item) => Number(item?.unit_index) === unitIdx) || units[unitIdx - 1] || {};
        const fallbackTag = row?.asset_tag_code ? `${String(row.asset_tag_code).trim()}-${unitIdx}` : null;
        desiredRecords.push({
          rowKey,
          unitIndex: unitIdx,
          name: String(unit?.name || `${baseName} (${unitIdx})`).trim(),
          asset_tag_code: String(unit?.asset_tag_code || fallbackTag || '').trim() || null,
          image_url: String(unit?.image_url || row?.image_url || '').trim() || null,
          storage_location: String(unit?.storage_location || row?.storage_location || '').trim() || null,
          notes: String(unit?.notes || row?.description || '').trim() || null,
          metadata: {
            source_expense_quantity: qty,
            asset_registration_mode: 'per_unit',
            unit_price: toNum(row?.unit_price),
          },
        });
      }
      return;
    }

    desiredRecords.push({
      rowKey,
      unitIndex: 1,
      name: baseName,
      asset_tag_code: String(row?.asset_tag_code || '').trim() || null,
      image_url: String(row?.image_url || '').trim() || null,
      storage_location: String(row?.storage_location || '').trim() || null,
      notes: String(row?.description || '').trim() || null,
      metadata: {
        source_expense_quantity: qty,
        asset_registration_mode: 'single',
        unit_price: toNum(row?.unit_price),
        total_price: toNum(row?.total_price),
      },
    });
  });

  if (desiredRecords.length === 0) return { created: 0, updated: 0 };

  const { data: existingRows, error: fetchError } = await supabase
    .from('assets')
    .select('id,source_expense_row_key,source_expense_unit_index,name,asset_tag_code,image_url,storage_location,notes,metadata')
    .eq('source_expense_document_id', expenseDocumentId);
  if (fetchError) throw fetchError;

  const existingByKey = new Map<string, any>();
  (existingRows || []).forEach((item: any) => {
    const key = `${String(item?.source_expense_row_key || '')}::${Number(item?.source_expense_unit_index || 0)}`;
    existingByKey.set(key, item);
  });

  let created = 0;
  let updated = 0;
  for (const desired of desiredRecords) {
    const mapKey = `${desired.rowKey}::${desired.unitIndex}`;
    const existing = existingByKey.get(mapKey);
    if (existing) {
      const { error: updateError } = await supabase
        .from('assets')
        .update({
          name: desired.name,
          asset_tag_code: desired.asset_tag_code ?? existing.asset_tag_code ?? null,
          image_url: desired.image_url ?? existing.image_url ?? null,
          storage_location: desired.storage_location ?? existing.storage_location ?? null,
          notes: desired.notes ?? existing.notes ?? null,
          metadata: { ...(existing.metadata || {}), ...desired.metadata },
          updated_by: userId || null,
        })
        .eq('id', existing.id);
      if (updateError) throw updateError;
      updated += 1;
    } else {
      const insertPayload: Record<string, any> = {
        name: desired.name,
        asset_tag_code: desired.asset_tag_code,
        image_url: desired.image_url,
        storage_location: desired.storage_location,
        notes: desired.notes,
        status: 'available',
        source_expense_document_id: expenseDocumentId,
        source_expense_row_key: desired.rowKey,
        source_expense_unit_index: desired.unitIndex,
        metadata: desired.metadata,
        created_by: userId || null,
        updated_by: userId || null,
      };
      if (orgId) insertPayload.org_id = orgId;
      const { error: insertError } = await supabase.from('assets').insert(insertPayload);
      if (insertError) throw insertError;
      created += 1;
    }
  }

  return { created, updated };
};

export const syncExpenseOrganizationUsageStock = async ({
  supabase,
  expenseDocumentId,
  expenseItems,
  previousAppliedMap = {},
}: {
  supabase: SupabaseClient;
  expenseDocumentId: string;
  expenseItems: any[];
  previousAppliedMap?: Record<string, { productId: string; shelfId: string; qty: number }>;
}): Promise<{ nextAppliedMap: Record<string, { productId: string; shelfId: string; qty: number }>; adjustedProducts: number }> => {
  if (!expenseDocumentId) return { nextAppliedMap: previousAppliedMap, adjustedProducts: 0 };

  const rows = Array.isArray(expenseItems) ? expenseItems : [];
  const nextAppliedMap: Record<string, { productId: string; shelfId: string; qty: number }> = {};
  const deltas: Array<{ productId: string; shelfId: string; delta: number }> = [];
  const affectedProductIds = new Set<string>();

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (resolveExpenseNature(row) !== 'org_usage') continue;
    const productId = String(row?.product_id || '').trim();
    const productType = String(row?.product_type || '').trim().toLowerCase();
    const sourceModule = String(row?.product_module || row?.source_module || 'products').trim();
    if (!productId || productType === 'service' || (sourceModule && sourceModule !== 'products')) continue;

    let shelfId = String(row?.source_shelf_id || row?.shelf_id || '').trim();
    if (!shelfId) {
      const { data: shelfRows } = await supabase
        .from('product_inventory')
        .select('shelf_id,stock')
        .eq('product_id', productId)
        .order('stock', { ascending: false })
        .limit(1);
      shelfId = String(shelfRows?.[0]?.shelf_id || '').trim();
    }
    if (!shelfId) continue;

    const rowKey = buildStableExpenseRowKey(row, index);
    const qty = Math.max(0, toNum(row?.quantity));
    nextAppliedMap[rowKey] = { productId, shelfId, qty };

    const prev = previousAppliedMap[rowKey];
    if (prev && prev.productId === productId && prev.shelfId === shelfId) {
      const diff = qty - toNum(prev.qty);
      if (Math.abs(diff) > 0.0001) {
        deltas.push({ productId, shelfId, delta: -diff });
        affectedProductIds.add(productId);
      }
    } else {
      if (prev && toNum(prev.qty) > 0) {
        deltas.push({ productId: prev.productId, shelfId: prev.shelfId, delta: toNum(prev.qty) });
        affectedProductIds.add(prev.productId);
      }
      if (qty > 0) {
        deltas.push({ productId, shelfId, delta: -qty });
        affectedProductIds.add(productId);
      }
    }
  }

  // Restore stock for rows that were removed or changed away from org_usage.
  Object.entries(previousAppliedMap).forEach(([rowKey, prev]) => {
    if (!nextAppliedMap[rowKey] && toNum(prev?.qty) > 0 && prev?.productId && prev?.shelfId) {
      deltas.push({ productId: prev.productId, shelfId: prev.shelfId, delta: toNum(prev.qty) });
      affectedProductIds.add(prev.productId);
    }
  });

  if (deltas.length > 0) {
    await applyInventoryDeltas(supabase, deltas);
    await syncMultipleProductsStock(supabase, Array.from(affectedProductIds));
  }

  return { nextAppliedMap, adjustedProducts: affectedProductIds.size };
};
