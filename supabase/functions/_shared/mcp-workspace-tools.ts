import type { McpAuthContext, McpStorageAdapter } from './mcp-runtime.ts';

type Args = Record<string, unknown>;
type CanReadRecord = (moduleId: string, recordId: string) => Promise<Record<string, any> | null>;
type CanViewField = (moduleId: string, field: string) => boolean;

const uuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

const page = {
  limit: { type: 'integer', minimum: 1, maximum: 50 },
  afterId: { type: 'string', format: 'uuid' },
};
const identifier = { type: 'string', format: 'uuid' };

const workspaceTools = [
  {
    name: 'list_reports',
    description: 'فهرست گزارش‌های ذخیره‌شده‌ای که کاربر اجازهٔ مشاهدهٔ آن‌ها را دارد.',
    properties: page,
    required: [],
  },
  {
    name: 'get_report_snapshot',
    description: 'آخرین نتیجهٔ ذخیره‌شدهٔ گزارش مجاز یا یک نتیجهٔ مشخص را با سقف ۲۵ گروه نمایش می‌دهد.',
    properties: { reportId: identifier, snapshotId: identifier },
    required: ['reportId'],
  },
  {
    name: 'list_workflows',
    description: 'فهرست گردش‌کارها و اتوماسیون‌های مجاز، همراه وضعیت و زمان آخرین اجرا.',
    properties: { ...page, moduleId: { type: 'string' } },
    required: [],
  },
  {
    name: 'list_record_processes',
    description: 'اجراهای فرآیند مرتبط با یک رکورد مجاز را برای بررسی وضعیت و مراحل پیدا می‌کند.',
    properties: { ...page, moduleId: { type: 'string' }, recordId: identifier },
    required: ['moduleId', 'recordId'],
  },
  {
    name: 'list_process_stages',
    description: 'مراحل مجاز یک الگوی فرآیند یا اجرای فرآیند را به ترتیب نمایش می‌دهد.',
    properties: { parentId: identifier, kind: { enum: ['template', 'run'] }, limit: page.limit, offset: { type: 'integer', minimum: 0, maximum: 1000 } },
    required: ['parentId', 'kind'],
  },
  {
    name: 'resolve_record_file',
    description: 'دریافت پیوند موقت یک فایل مشخص از رکورد مجاز.',
    properties: { moduleId: { type: 'string' }, recordId: identifier, fileId: identifier },
    required: ['moduleId', 'recordId', 'fileId'],
  },
  {
    name:'open_record_media',
    description:'تحویل مستقیم تصویر PNG یا JPEG و سند PDF تا دو مگابایت برای بررسی در ایجنت سازگار با محتوای چندرسانه‌ای.',
    properties: { moduleId: { type: 'string' }, recordId: identifier, fileId: identifier },
    required: ['moduleId','recordId','fileId'],
  },
  {
    name:'list_legacy_record_files',
    description:'جستجوی پیوست‌های قدیمی رکورد که به بایگانی جدید منتقل نشده‌اند. سرور پیوند بیرونی را باز نمی‌کند.',
    properties: { ...page, moduleId: {type:'string'}, recordId: identifier },
    required: ['moduleId','recordId'],
  },
  {
    name: 'read_record_file',
    description: 'خواندن محتوای یک فایل متنی کوچک از فایل‌های مجاز همان رکورد.',
    properties: { moduleId: { type: 'string' }, recordId: identifier, fileId: identifier },
    required: ['moduleId', 'recordId', 'fileId'],
  },
  {
    name: 'list_record_files',
    description: 'فهرست فایل‌های مجاز رکورد را به همراه پیوند موقت دانلود برمی‌گرداند.',
    properties: { ...page, moduleId: { type: 'string' }, recordId: identifier },
    required: ['moduleId', 'recordId'],
  },
] as const;

export const isWorkspaceTool = (name: string) => workspaceTools.some(tool => tool.name === name);

const canViewSection = (auth: McpAuthContext, key: string, field?: string) => {
  const permission = auth.permissions?.[key];
  if (permission?.view === false || (field && (permission?.fields?.[field] === false || permission?.field_actions?.[field]?.view === false))) return false;
  return Boolean(permission) || auth.isOwner;
};

export const mcpWorkspaceTools = (auth: McpAuthContext, advancedReports: boolean) =>
  auth.scopes.includes('mcp:read') ? workspaceTools
    .filter(({ name }) => name.includes('record_file') || name==='open_record_media'
      ? auth.permissions?.__files_access?.view!==false && auth.permissions?.__files_access?.fields?.record_files_manager!==false
        && auth.permissions?.__files_access?.field_actions?.record_files_manager?.view!==false
      : name === 'list_reports' ? advancedReports && canViewSection(auth, '__reports', 'hub_page')
      : name === 'get_report_snapshot' ? advancedReports && canViewSection(auth, '__reports', 'hub_page')
        && canViewSection(auth, '__reports', 'archive_view')
      : name === 'list_workflows' ? canViewSection(auth, '__workflows') : true)
    .map(({ name, description, properties, required }) => ({
      name, description,
      inputSchema: { type: 'object', properties, required, additionalProperties: false },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    })) : [];

const contains = (value: unknown, id: string | null) => Boolean(id && Array.isArray(value) && value.includes(id));

function reportVisible(row: Record<string, any>, auth: McpAuthContext) {
  const config = row.config || {};
  return canViewSection(auth, '__reports', 'all_reports')
    || contains(config.viewer_user_ids, auth.userId)
    || contains(config.viewer_role_ids, auth.roleId)
    || (['true', true].includes(config.schedule?.enabled) && contains(config.schedule?.recipient_user_ids, auth.userId));
}

function pageSize(value: unknown) {
  return typeof value === 'number' && Number.isInteger(value) ? Math.max(1, Math.min(value, 50)) : 20;
}

export async function readMcpWorkspaceTool(
  name: string, args: Args, auth: McpAuthContext, storage: McpStorageAdapter,
  canReadRecord: CanReadRecord, canViewField: CanViewField, canViewModule: (moduleId: string) => boolean,
  advancedReports: boolean,
) {
  if (!mcpWorkspaceTools(auth, advancedReports).some(tool => tool.name === name)) {
    throw new Error('دسترسی خواندن به این بخش تأیید نشد.');
  }
  const limit = pageSize(args.limit);
  const org = { org_id: `eq.${auth.orgId}` };
  if (args.afterId !== undefined && !uuid(args.afterId)) throw new Error('شناسهٔ صفحهٔ بعد معتبر نیست.');
  const paginated = { ...org, order: 'id.asc', limit, ...(args.afterId ? { id: `gt.${args.afterId}` } : {}) };

  if (name === 'list_reports') {
    const rows = await storage.select('report_definitions', {
      ...paginated, select: 'id,name,description,module_id,report_type,is_active,updated_at,config',
    });
    return {
      reports: rows.filter(row => (!row.module_id || canViewModule(row.module_id)) && reportVisible(row, auth))
        .map(({ id, name, description, module_id, report_type, is_active, updated_at }) =>
          ({ id, name, description, module_id, report_type, is_active, updated_at })),
      nextAfterId: rows.length === limit ? rows.at(-1)?.id : null,
    };
  }

  if (name === 'get_report_snapshot') {
    if (!uuid(args.reportId) || (args.snapshotId !== undefined && !uuid(args.snapshotId))) {
      throw new Error('شناسهٔ گزارش یا نتیجه معتبر نیست.');
    }
    const [report] = await storage.select('report_definitions', {
      ...org, id: `eq.${args.reportId}`, select: 'id,org_id,name,module_id,config,created_by', limit: 1,
    });
    if (!report || (report.module_id && !canViewModule(report.module_id)) || (report.created_by !== auth.userId && !reportVisible(report, auth))) {
      throw new Error('دسترسی به آرشیو این گزارش تأیید نشد.');
    }
    const [snapshot] = await storage.select('report_result_snapshots', {
      ...org, report_id: `eq.${args.reportId}`, select: 'id,name,source,captured_at,row_count,summary_payload',
      ...(args.snapshotId ? { id: `eq.${args.snapshotId}` } : {}),
      or: `(expires_at.is.null,expires_at.gt.${new Date().toISOString()})`,
      order: 'captured_at.desc,id.desc', limit: 1,
    });
    if (!snapshot) return { reportName: report.name, snapshot: null };
    const { summary_payload: summary, ...metadata } = snapshot;
    const groups = Array.isArray(summary?.groups) ? summary.groups : [];
    return {
      reportName: report.name, snapshot: metadata,
      totalMetricValue: summary?.total_metric_value ?? null,
      groups: groups.slice(0, 25),
      groupsTruncated: groups.length > 25,
    };
  }

  if (name === 'list_workflows') {
    const rows = await storage.select('workflows', {
      ...paginated, select: 'id,name,description,module_id,module_ids,scope_type,trigger_type,is_active,last_run_at',
    });
    const workflows = rows.filter(row => {
      const modules = [row.module_id, ...(Array.isArray(row.module_ids) ? row.module_ids : [])].filter(Boolean);
      return modules.length > 0 && modules.every(moduleId => canViewModule(moduleId))
        && (!args.moduleId || modules.includes(args.moduleId));
    });
    return { workflows, nextAfterId: rows.length === limit ? rows.at(-1)?.id : null };
  }

  if (name === 'list_record_processes') {
    const moduleId = typeof args.moduleId === 'string' ? args.moduleId : '';
    if (!canViewModule('process_runs') || !uuid(args.recordId) || !await canReadRecord(moduleId, args.recordId)) {
      throw new Error('دسترسی به فرآیندهای رکورد تأیید نشد.');
    }
    const rows = await storage.select('process_runs', {
      ...paginated, module_id: `eq.${moduleId}`, record_id: `eq.${args.recordId}`, select: 'id',
    });
    const processes = [];
    for (const row of rows) {
      if (!uuid(row.id)) continue;
      const process = await canReadRecord('process_runs', row.id);
      if (!process) continue;
      const fields = ['process_name', 'status', 'template_id', 'created_at', 'updated_at'];
      processes.push({ id: row.id, ...Object.fromEntries(fields
        .filter(field => canViewField('process_runs', field))
        .map(field => [field, process[field]])) });
    }
    return { processes, nextAfterId: rows.length === limit ? rows.at(-1)?.id : null };
  }

  if (name === 'list_process_stages') {
    const template = args.kind === 'template';
    if ((!template && args.kind !== 'run') || !uuid(args.parentId)) throw new Error('نوع یا شناسهٔ فرآیند معتبر نیست.');
    const moduleId = template ? 'process_templates' : 'process_runs';
    const field = template ? 'template_stages_preview' : 'run_stages_preview';
    const parent = await canReadRecord(moduleId, args.parentId);
    if (!parent || !canViewField(moduleId, field)) throw new Error('دسترسی به مراحل فرآیند تأیید نشد.');
    if (!template && parent.record_id && (!uuid(parent.record_id) || !await canReadRecord(parent.module_id, parent.record_id))) {
      throw new Error('دسترسی به رکورد مرتبط با اجرای فرآیند تأیید نشد.');
    }
    const offset = Number.isInteger(args.offset) && Number(args.offset) >= 0 ? Number(args.offset) : 0;
    if (offset > 1000) throw new Error('بازهٔ مراحل بیش از حد مجاز است.');
    // Stage rows inherit the organization through their parent FK.
    const stages = await storage.select(template ? 'process_template_stages' : 'process_run_stages', {
      [template ? 'template_id' : 'process_run_id']: `eq.${args.parentId}`,
      select: template ? 'id,stage_name,sort_order,default_status,process_lane_key,process_node_key'
        : 'id,stage_name,sort_order,status,line_no,planned_start_at,planned_due_at,started_at,completed_at,process_node_key',
      order: 'sort_order.asc,id.asc', limit, offset,
    });
    return { stages, nextOffset: stages.length === limit && offset + limit <= 1000 ? offset + limit : null };
  }

  const moduleId = typeof args.moduleId === 'string' ? args.moduleId : '';
  if (auth.permissions?.__files_access?.view === false
    || !canViewField('__files_access', 'record_files_manager')
    || !uuid(args.recordId) || !await canReadRecord(moduleId, args.recordId)) {
    throw new Error('دسترسی به رکورد فایل تأیید نشد.');
  }
  const readContent = name === 'read_record_file';
  const singleFile = readContent || name === 'resolve_record_file' || name==='open_record_media';
  if (singleFile && !uuid(args.fileId)) throw new Error('شناسهٔ فایل معتبر نیست.');
  const entries = name==='list_legacy_record_files' ? [] : await storage.select('file_entries', {
    ...paginated, ...(singleFile ? { id: `eq.${args.fileId}`, limit: 1 } : {}), module_id: `eq.${moduleId}`, record_id: `eq.${args.recordId}`, is_deleted: 'eq.false',
    select: 'id,asset_id,source_module_id,source_record_id,source_field_key,created_at',
  });
  const assetIds = [...new Set(entries.map(entry => entry.asset_id).filter(uuid))];
  const assets = assetIds.length ? await storage.select('file_assets', {
    ...org, id: `in.(${assetIds.join(',')})`,
    select: 'id,display_name,mime_type,file_size_bytes,storage_bucket,storage_path,visibility,uploaded_by,origin_module_id,origin_record_id',
  }) : [];
  const allowedRecords = new Map<string, Promise<Record<string, any> | null>>();
  const recordAllowed = (sourceModule: string, sourceId: string) => {
    const key = `${sourceModule}:${sourceId}`;
    if (!allowedRecords.has(key)) allowedRecords.set(key, canReadRecord(sourceModule, sourceId));
    return allowedRecords.get(key);
  };
  const files = [];
  for (const entry of entries) {
    const asset = assets.find(item => item.id === entry.asset_id);
    if (!asset || (asset.visibility === 'private' && asset.uploaded_by !== auth.userId)) continue;
    const sourceModule = entry.source_module_id || moduleId;
    const sourceId = entry.source_record_id || args.recordId;
    if (!uuid(sourceId) || !await recordAllowed(sourceModule, sourceId)) continue;
    if (entry.source_field_key && !canViewField(sourceModule, entry.source_field_key)) continue;
    if (!uuid(asset.origin_record_id) || !await recordAllowed(asset.origin_module_id, asset.origin_record_id)) continue;
    const downloadUrl = storage.signRecordFile ? await storage.signRecordFile(asset.storage_bucket, asset.storage_path, asset.origin_module_id, asset.origin_record_id, auth.orgId) : null;
    files.push({ id: entry.id, name: asset.display_name, mimeType: asset.mime_type, bytes: asset.file_size_bytes, downloadUrl });
  }
  if (name==='list_legacy_record_files' || (singleFile && !entries.length)) {
    const legacy=await storage.select('record_files',{
      ...paginated, ...(singleFile?{id:'eq.'+args.fileId,limit:1}:{}),
      module_id:'eq.'+moduleId,record_id:'eq.'+args.recordId,file_entry_id:'is.null',asset_id:'is.null',is_shortcut:'eq.false',
      select:'id,file_url,file_name,mime_type,source_module_id,source_record_id',
    });
    for (const row of legacy) {
      const source=row.source_module_id || moduleId;
      const record=row.source_record_id || args.recordId;
      if (!uuid(record) || !await recordAllowed(source,record)) continue;
      let url:URL;
      try { url=new URL(row.file_url); } catch { continue; }
      if (url.protocol!=='https:' || url.username || url.password || url.port) continue;
      const info={id:row.id,name:row.file_name,mimeType:row.mime_type,bytes:null};
      if (url.origin!==storage.fileOrigin) {
        // External references are data only. Never proxy, sign or forward them.
        if (!singleFile && !url.search && !url.hash && /^[\w.-]+\.[a-z]{2,}$/i.test(url.hostname)
          && !/\.(local|internal|localhost)$/i.test(url.hostname) && !url.pathname.includes('/storage/v1/')) {
          files.push({...info,downloadUrl:null,externalReference:url.href});
        }
        continue;
      }
      const match=url.pathname.match(/^\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/);
      if (!match || !storage.signRecordFile) continue;
      let path:string;
      try {path=decodeURIComponent(match[2]);} catch {continue;}
      const downloadUrl=await storage.signRecordFile(match[1],path,source,record,auth.orgId);
      if (downloadUrl) files.push({...info,downloadUrl});
    }
    if (!singleFile) return {files,nextAfterId:legacy.length===limit?legacy.at(-1)?.id:null};
  }
  if (name==='open_record_media') {
    const file=files[0];
    const mimeType=String(file?.mimeType || '').split(';')[0].toLowerCase();
    if (!file?.downloadUrl || !storage.readBinaryFile || !['image/png','image/jpeg','application/pdf'].includes(mimeType)) {
      throw new Error('تصویر یا سند مجاز پیدا نشد.');
    }
    return {name:file.name,mimeType,base64:await storage.readBinaryFile(file.downloadUrl,mimeType)};
  }
  if (name === 'resolve_record_file') {
    if (!files[0]?.downloadUrl) throw new Error('پیوند فایل مجاز در دسترس نیست.');
    return files[0];
  }
  if (readContent) {
    const file = files[0];
    const mime = String(file?.mimeType || '').split(';')[0].toLowerCase();
    if (!file?.downloadUrl || !storage.readSmallTextFile
      || !['text/plain', 'text/csv', 'text/tab-separated-values', 'text/markdown', 'application/json'].includes(mime)) {
      throw new Error('این فایل در دسترس نیست یا قالب آن برای خواندن متن پشتیبانی نمی‌شود.');
    }
    const content = await storage.readSmallTextFile(file.downloadUrl);
    return { name: file.name, mimeType: mime, content };
  }
  return { files, nextAfterId: entries.length === limit ? entries.at(-1)?.id : null };
}
