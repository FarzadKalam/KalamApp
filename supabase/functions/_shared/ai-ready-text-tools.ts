// Shared AI tools for reading, creating, and updating per-org long-text ready_texts.
// All operations are fail-closed, strictly scoped by org_id, and respect module __ready_texts_* permissions.

const isUuid = (value: unknown): boolean =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim());

export const resolveReadyTextPermissionsServer = (
  permissions: Record<string, any> | null | undefined,
  moduleId: string,
) => {
  const cleanModule = String(moduleId || '').trim();
  if (!cleanModule) {
    return { canView: false, canAdd: false, canEdit: false, canDelete: false };
  }
  const modPerm = permissions?.[cleanModule] || {};
  const fields = modPerm.fields || {};
  const canViewRoot = modPerm.view !== false;
  const canEditRoot = modPerm.edit !== false;
  const canDeleteRoot = modPerm.delete !== false;
  const canView = canViewRoot && fields.__ready_texts_view !== false;
  return {
    canView,
    canAdd: canView && canEditRoot && fields.__ready_texts_add !== false,
    canEdit: canView && canEditRoot && fields.__ready_texts_edit !== false,
    canDelete: canView && canDeleteRoot && fields.__ready_texts_delete !== false,
  };
};

const stripHtmlCompact = (raw: unknown): string => String(raw || '')
  .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6])\s*\/?>/gi, '\n')
  .replace(/<\s*li[^>]*>/gi, '- ')
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&lt;/gi, '<')
  .replace(/&gt;/gi, '>')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

export const AI_READY_TEXT_TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'list_ready_texts',
      description: 'فهرست متن‌های آمادهٔ فیلدهای متنی بلند برای یک ماژول مشخص (مثل invoices، customers، tasks، marketing_leads) را مطابق با دسترسی کاربر می‌خواند.',
      parameters: {
        type: 'object',
        properties: {
          moduleId: { type: 'string', description: 'شناسهٔ ماژول مثل invoices یا customers' },
          query: { type: 'string', description: 'جستجو در عنوان یا متن (اختیاری)' },
        },
        required: ['moduleId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'prepare_ready_text',
      description: 'پیش‌نویس ایجاد یا ویرایش یک متن آمادهٔ فیلد متنی بلند برای یک ماژول را مطابق با دسترسی کاربر آماده می‌کند تا با تأیید کاربر ثبت شود.',
      parameters: {
        type: 'object',
        properties: {
          operation: { type: 'string', enum: ['create', 'update'] },
          moduleId: { type: 'string', description: 'شناسهٔ ماژول مثل invoices یا customers' },
          readyTextId: { type: 'string', description: 'شناسهٔ متن آماده برای ویرایش (فقط در operation=update)' },
          title: { type: 'string', description: 'عنوان متن آماده' },
          content: { type: 'string', description: 'متن کامل آماده (ساده یا HTML مجاز)' },
          isPinned: { type: 'boolean', description: 'آیا این متن به‌عنوان پیش‌فرض/پین‌شده در ماژول قرار بگیرد؟' },
        },
        required: ['operation', 'moduleId', 'title', 'content'],
      },
    },
  },
];

export const createReadyTextToolRuntime = (ctx: {
  supabaseUrl: string;
  serviceRoleKey: string;
  authContext: any;
  restSelect: (url: string, key: string, table: string, params: Record<string, any>) => Promise<any[]>;
}) => {
  const pendingOperations: any[] = [];
  const { supabaseUrl, serviceRoleKey, authContext, restSelect } = ctx;

  const execute = async (name: string, args: any) => {
    const moduleId = String(args?.moduleId || '').trim();
    if (!moduleId || !/^[a-z][a-z0-9_]{1,63}$/i.test(moduleId)) {
      throw new Error('شناسهٔ ماژول برای متن آماده معتبر نیست.');
    }
    const perm = resolveReadyTextPermissionsServer(authContext?.permissions, moduleId);

    if (name === 'list_ready_texts') {
      if (!perm.canView) {
        return { allowed: false, message: 'شما دسترسی مشاهدهٔ متن‌های آمادهٔ این ماژول را ندارید.', items: [] };
      }
      const rows = await restSelect(supabaseUrl, serviceRoleKey, 'ready_texts', {
        org_id: `eq.${authContext.orgId}`,
        module_id: `eq.${moduleId}`,
        select: 'id,module_id,title,content,is_pinned,updated_at',
        order: 'is_pinned.desc,updated_at.desc',
        limit: 40,
      }).catch(() => []);
      const q = String(args?.query || '').trim().toLowerCase();
      const filtered = (Array.isArray(rows) ? rows : []).filter((row: any) => {
        if (!q) return true;
        return String(row?.title || '').toLowerCase().includes(q)
          || stripHtmlCompact(row?.content).toLowerCase().includes(q);
      });
      return {
        allowed: true,
        canAdd: perm.canAdd,
        canEdit: perm.canEdit,
        moduleId,
        items: filtered.slice(0, 25).map((row: any) => ({
          id: row.id,
          title: row.title,
          isPinned: Boolean(row.is_pinned),
          contentPreview: stripHtmlCompact(row.content).slice(0, 900),
          content: String(row.content || '').slice(0, 4000),
        })),
      };
    }

    if (name === 'prepare_ready_text') {
      const operation = String(args?.operation || 'create').trim().toLowerCase();
      const title = String(args?.title || '').trim().slice(0, 200);
      const content = String(args?.content || '').trim().slice(0, 20000);
      const readyTextId = String(args?.readyTextId || '').trim();
      const isPinned = Boolean(args?.isPinned);

      if (!title || !content) throw new Error('عنوان و متن آماده الزامی هستند.');
      if (operation === 'create' && !perm.canAdd) {
        return { allowed: false, message: 'شما دسترسی ایجاد متن آماده در این ماژول را ندارید.' };
      }
      if (operation === 'update') {
        if (!perm.canEdit) {
          return { allowed: false, message: 'شما دسترسی ویرایش متن آماده در این ماژول را ندارید.' };
        }
        if (!isUuid(readyTextId)) throw new Error('شناسهٔ متن آماده برای ویرایش معتبر نیست.');
        const existing = await restSelect(supabaseUrl, serviceRoleKey, 'ready_texts', {
          id: `eq.${readyTextId}`,
          org_id: `eq.${authContext.orgId}`,
          module_id: `eq.${moduleId}`,
          select: 'id,title,is_pinned',
          limit: 1,
        }).catch(() => []);
        if (!existing?.length) throw new Error('متن آمادهٔ مورد نظر در این سازمان و ماژول یافت نشد.');
      }

      const proposal = {
        operation: operation === 'update' ? 'update' : 'create',
        module_id: moduleId,
        ...(operation === 'update' ? { ready_text_id: readyTextId } : {}),
        title,
        content,
        is_pinned: isPinned,
        summaryLines: [
          `${operation === 'update' ? 'ویرایش' : 'ایجاد'} متن آماده «${title}» در ماژول «${moduleId}»${isPinned ? ' (پین‌شده / پیش‌فرض)' : ''}`,
        ],
      };
      pendingOperations.push(proposal);
      return {
        prepared: true,
        requiresConfirmation: true,
        message: 'پیش‌نویس متن آماده ایجاد شد و منتظر تأیید کاربر است.',
        summary: proposal.summaryLines[0],
      };
    }

    throw new Error('ابزار متن آماده نامعتبر است.');
  };

  return {
    tools: AI_READY_TEXT_TOOL_DEFS,
    pendingOperations,
    execute,
  };
};

export const executeReadyTextOperation = async (ctx: {
  supabaseUrl: string;
  serviceRoleKey: string;
  authContext: any;
  proposed: any;
  restSelect: (url: string, key: string, table: string, params: Record<string, any>) => Promise<any[]>;
  restInsert: (url: string, key: string, table: string, rows: any[]) => Promise<any[]>;
  restPatch: (url: string, key: string, table: string, match: Record<string, any>, patch: Record<string, any>) => Promise<any[]>;
}) => {
  const { supabaseUrl, serviceRoleKey, authContext, proposed, restSelect, restInsert, restPatch } = ctx;
  const moduleId = String(proposed?.module_id || '').trim();
  const operation = String(proposed?.operation || 'create').trim().toLowerCase();
  const title = String(proposed?.title || '').trim().slice(0, 200);
  const content = String(proposed?.content || '').trim().slice(0, 20000);
  const isPinned = Boolean(proposed?.is_pinned);
  if (!moduleId || !title || !content) {
    return { status: 400, payload: { success: false, message: 'اطلاعات متن آماده ناقص است.' } };
  }
  const perm = resolveReadyTextPermissionsServer(authContext?.permissions, moduleId);
  const nowIso = new Date().toISOString();

  if (operation === 'update') {
    if (!perm.canEdit) {
      return { status: 403, payload: { success: false, message: 'شما دسترسی ویرایش متن آماده در این ماژول را ندارید.' } };
    }
    const readyTextId = String(proposed?.ready_text_id || '').trim();
    if (!isUuid(readyTextId)) {
      return { status: 400, payload: { success: false, message: 'شناسهٔ متن آماده معتبر نیست.' } };
    }
    const existing = await restSelect(supabaseUrl, serviceRoleKey, 'ready_texts', {
      id: `eq.${readyTextId}`,
      org_id: `eq.${authContext.orgId}`,
      module_id: `eq.${moduleId}`,
      select: 'id',
      limit: 1,
    }).catch(() => []);
    if (!existing?.length) {
      return { status: 404, payload: { success: false, message: 'متن آمادهٔ مورد نظر یافت نشد.' } };
    }
    await restPatch(supabaseUrl, serviceRoleKey, 'ready_texts', {
      id: `eq.${readyTextId}`,
      org_id: `eq.${authContext.orgId}`,
    }, {
      title,
      content,
      is_pinned: isPinned,
      updated_by: authContext.userId,
      updated_at: nowIso,
    });
    return {
      status: 200,
      payload: {
        success: true,
        executed: true,
        ready_text_id: readyTextId,
        message: `متن آماده «${title}» با موفقیت ویرایش شد.`,
      },
    };
  }

  if (!perm.canAdd) {
    return { status: 403, payload: { success: false, message: 'شما دسترسی ایجاد متن آماده در این ماژول را ندارید.' } };
  }
  const inserted = await restInsert(supabaseUrl, serviceRoleKey, 'ready_texts', [{
    org_id: authContext.orgId,
    module_id: moduleId,
    title,
    content,
    is_pinned: isPinned,
    created_by: authContext.userId,
    updated_by: authContext.userId,
    created_at: nowIso,
    updated_at: nowIso,
  }]);
  return {
    status: 200,
    payload: {
      success: true,
      executed: true,
      ready_text_id: inserted?.[0]?.id || null,
      message: `متن آماده «${title}» با موفقیت ایجاد شد.`,
    },
  };
};
