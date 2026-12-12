/**
 * به‌روزرسانی درجای ردیف‌های لیست/کانبان بدون بارگذاری دوبارهٔ کل نما.
 *
 * هر تغییر یا ردیف تازهٔ خوانده‌شده از سرور است (`row`) یا `null` یعنی رکورد حذف
 * شده یا دیگر با فیلترهای همین نما هم‌خوان نیست.
 */
export type ModuleListLiveRowChange = {
  id: string;
  row: Record<string, any> | null;
  action?: 'insert' | 'update' | 'delete' | string | null;
};

export type ModuleListKanbanColumnState = {
  rows: any[];
  total: number;
  loading: boolean;
};

const rowIdOf = (row: any) => String(row?.id ?? '').trim();

const normalizeChanges = (changes: ModuleListLiveRowChange[]) => {
  const byId = new Map<string, ModuleListLiveRowChange>();
  changes.forEach((change) => {
    const id = String(change?.id ?? '').trim();
    if (!id) return;
    byId.set(id, { ...change, id });
  });
  return byId;
};

/**
 * تغییرات را روی یک آرایهٔ ساده اعمال می‌کند: جایگزینی در همان جایگاه، حذف ردیف‌های
 * نامرتبط و (در صورت اجازه) افزودن ردیف تازه به ابتدای فهرست.
 */
export const applyLiveRowChangesToRows = <T extends Record<string, any>>(
  rows: T[],
  changes: ModuleListLiveRowChange[],
  options: { insertMissing?: boolean } = {},
): T[] => {
  const byId = normalizeChanges(changes);
  if (byId.size === 0) return rows;
  let changed = false;
  const seen = new Set<string>();
  const next: T[] = [];
  rows.forEach((row) => {
    const id = rowIdOf(row);
    const change = id ? byId.get(id) : undefined;
    if (!change) {
      next.push(row);
      return;
    }
    seen.add(id);
    changed = true;
    if (!change.row) return;
    next.push({ ...row, ...change.row, id: row.id } as T);
  });
  if (options.insertMissing) {
    const inserted: T[] = [];
    byId.forEach((change, id) => {
      if (seen.has(id) || !change.row || change.action !== 'insert') return;
      inserted.push({ ...change.row, id: change.row.id ?? id } as unknown as T);
    });
    if (inserted.length) {
      changed = true;
      next.unshift(...inserted);
    }
  }
  return changed ? next : rows;
};

/**
 * تغییرات را روی ستون‌های کانبان اعمال می‌کند. اگر مقدار ستون گروه‌بندی عوض شده باشد
 * کارت به بالای ستون مقصد منتقل و شمارنده‌ها اصلاح می‌شوند. رکوردی که در هیچ ستون
 * بارگذاری‌شده‌ای نیست فقط در حالت `insert` اضافه می‌شود تا شمارش ستون‌هایی که هنوز
 * کامل بارگذاری نشده‌اند دوبار حساب نشود.
 */
export const applyLiveRowChangesToKanbanColumns = (
  columns: Record<string, ModuleListKanbanColumnState>,
  changes: ModuleListLiveRowChange[],
  groupBy: string,
): Record<string, ModuleListKanbanColumnState> => {
  const byId = normalizeChanges(changes);
  if (byId.size === 0 || !groupBy) return columns;
  let next = columns;
  const ensureCopy = (key: string) => {
    if (next === columns) next = { ...columns };
    if (next[key] === columns[key]) next[key] = { ...columns[key], rows: [...columns[key].rows] };
    return next[key];
  };

  byId.forEach((change, id) => {
    let sourceKey: string | null = null;
    let sourceIndex = -1;
    for (const [key, column] of Object.entries(next)) {
      const index = (column?.rows || []).findIndex((row: any) => rowIdOf(row) === id);
      if (index >= 0) {
        sourceKey = key;
        sourceIndex = index;
        break;
      }
    }
    const sourceRow = sourceKey ? next[sourceKey].rows[sourceIndex] : null;

    if (!change.row) {
      if (!sourceKey) return;
      const source = ensureCopy(sourceKey);
      source.rows.splice(sourceIndex, 1);
      source.total = Math.max(0, Number(source.total || 0) - 1);
      return;
    }

    const merged = sourceRow ? { ...sourceRow, ...change.row, id: sourceRow.id } : { ...change.row };
    const targetKey = String(merged?.[groupBy] ?? '');
    const hasTarget = Object.prototype.hasOwnProperty.call(next, targetKey);

    if (sourceKey && sourceKey === targetKey) {
      const source = ensureCopy(sourceKey);
      source.rows[sourceIndex] = merged;
      return;
    }
    if (sourceKey) {
      const source = ensureCopy(sourceKey);
      source.rows.splice(sourceIndex, 1);
      source.total = Math.max(0, Number(source.total || 0) - 1);
    } else if (change.action !== 'insert') {
      return;
    }
    if (!hasTarget) return;
    const target = ensureCopy(targetKey);
    target.rows.unshift(merged);
    target.total = Number(target.total || 0) + 1;
  });

  return next;
};
