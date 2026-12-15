export type ParsedWooProductRef = {
  parentId: string;
  variationId: string | null;
  isVariation: boolean;
};

const trim = (value: unknown) => String(value ?? '').trim();

export const isWooProductExternalId = (value: unknown): boolean => /^\d+(?::\d+)?$/.test(trim(value));

export const parseWooExternalProductId = (value: unknown): ParsedWooProductRef | null => {
  const raw = trim(value);
  const match = raw.match(/^(\d+)(?::(\d+))?$/);
  if (!match) return null;
  return {
    parentId: match[1],
    variationId: match[2] || null,
    isVariation: Boolean(match[2]),
  };
};

export const buildWooProductEndpoint = (externalId: unknown): string => {
  const parsed = parseWooExternalProductId(externalId);
  if (!parsed) throw new Error('شناسهٔ کالای فروشگاه معتبر نیست.');
  return parsed.isVariation
    ? `products/${parsed.parentId}/variations/${parsed.variationId}`
    : `products/${parsed.parentId}`;
};

export const formatWooVariationName = (parentName: unknown, variation: any): string => {
  const base = trim(parentName) || `محصول ${trim(variation?.parent_id || variation?.id)}`;
  const attrs = Array.isArray(variation?.attributes)
    ? variation.attributes
        .map((attr: any) => {
          const name = trim(attr?.name);
          const option = trim(attr?.option);
          if (!option) return '';
          return name ? `${name}: ${option}` : option;
        })
        .filter(Boolean)
    : [];
  if (attrs.length) return `${base} (${attrs.join('، ')})`;
  const varName = trim(variation?.name);
  if (varName && varName !== base) return varName;
  return `${base} #${trim(variation?.id)}`;
};

export const buildWooOrderLineItemRef = (externalId: unknown): { product_id: number; variation_id?: number } => {
  const parsed = parseWooExternalProductId(externalId);
  if (!parsed) throw new Error('ابتدا همهٔ کالاهای فاکتور را به فروشگاه متصل کنید.');
  return parsed.isVariation
    ? { product_id: Number(parsed.parentId), variation_id: Number(parsed.variationId) }
    : { product_id: Number(parsed.parentId) };
};
