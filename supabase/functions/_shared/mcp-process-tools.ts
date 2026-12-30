import type { McpAuthContext, McpStorageAdapter } from './mcp-runtime.ts';
import { materializeLegacyProcessGraph, isProcessGraphConnectionCyclic, normalizeProcessGraph } from '../mcp-server/_runtime-deps/processGraph.ts';
import { sha256Hex } from './mcp-oauth.ts';

const id = { type: 'string', format: 'uuid' };
const key = { type: 'string', maxLength: 120 };
const label = { type: 'string', maxLength: 180 };
const array = (properties: object, required: string[], maxItems: number) => ({
  type: 'array', maxItems, items: { type: 'object', properties, required, additionalProperties: false },
});
export const graphTools = [
  { name: 'get_process_graph', description: 'خواندن نقشهٔ الگو. برای ویرایش، نسخه و همهٔ مرحله‌ها و مسیرها را حفظ کن.',
    inputSchema: { type: 'object', properties: { templateId: id }, required: ['templateId'], additionalProperties: false } },
  { name: 'save_process_graph', description: 'ویرایش نام، ترتیب، مسیر و شاخه‌های دستی الگو. برای مرحلهٔ جدید id نده. حذف مرحله یا تغییر اتصال خودکار مجاز نیست.',
    inputSchema: { type: 'object', properties: { templateId: id, version: key,
      stages: array({ id, nodeKey: key, laneKey: key, name: label }, ['nodeKey','laneKey','name'], 100),
      lanes: array({ key, name: label }, ['key','name'], 30),
      triggers: array({ key, name: label, sourceNodeKey: { type: ['string','null'] },
        targetLaneKeys: { type: 'array', items: key }, manualEnabled: { type: 'boolean' } },
        ['key','name','sourceNodeKey','targetLaneKeys','manualEnabled'], 30) },
      required: ['templateId','version','stages','lanes','triggers'], additionalProperties: false } },
];
type Row = Record<string, any>;
function validKey(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,120}$/.test(value);
}
function unique(rows: Row[], field: string, max: number) {
  if (!Array.isArray(rows) || rows.length > max || rows.some(row => !validKey(row?.[field])
    || typeof row.name !== 'string' || row.name.length > 180)
    || new Set(rows.map(row => row[field])).size !== rows.length) throw new Error('نام یا کلید نامعتبر یا تکراری است.');
}
export async function processGraphCommand(auth: McpAuthContext, storage: McpStorageAdapter,
  template: Row, args: Row, save: boolean, multiLane: boolean) {
  const rows = await storage.select('process_template_stages', { template_id: 'eq.' + template.id,
    select: 'id,stage_name,sort_order,process_node_key,process_lane_key,metadata,updated_at', order: 'sort_order.asc,id.asc', limit: 101 });
  if (rows.length > 100) throw new Error('برای این الگوی بزرگ از پنل استفاده کنید.');
  const snapshot = rows.map(row => ({ id: row.id, version: row.updated_at })).sort((a,b) => a.id.localeCompare(b.id));
  const version = await sha256Hex(JSON.stringify([template.id,template.updated_at,snapshot]));
  const { graph, stages: old } = materializeLegacyProcessGraph(rows);
  const triggers = graph.triggers.map(({ key,name,sourceNodeKey,targetLaneKeys,manualEnabled }) =>
    ({ key,name,sourceNodeKey,targetLaneKeys,manualEnabled }));
  if (!save) return { templateId: template.id, version, lanes: graph.lanes.map(({ key,name }) => ({ key,name })),
    triggers, stages: old.map(row => ({ id: row.id, name: row.stage_name, nodeKey: row.process_node_key, laneKey: row.process_lane_key })) };
  if (!storage.saveTemplateGraph || version !== args.version) throw new Error('نسخهٔ الگو تغییر کرده است. نقشه را دوباره بخوانید.');
  unique(args.stages,'nodeKey',100);
  unique(args.lanes,'key',30);
  unique(args.triggers,'key',30);
  const laneKeys = new Set(args.lanes.map((lane: Row) => lane.key));
  if (!laneKeys.size || (laneKeys.size > 1 && !multiLane)) throw new Error('مسیرهای الگو با پلن سازگار نیستند.');
  const stages = args.stages.map((row: Row) => {
    const original = old.find(item => item.process_node_key === row.nodeKey);
    if (row.id !== original?.id || !laneKeys.has(row.laneKey) || !row.name.trim()) throw new Error('هویت یا مسیر مرحله معتبر نیست.');
    return { id: row.id, name: row.name.trim(), laneKey: row.laneKey, nodeKey: row.nodeKey };
  });
  if (old.some(item => !stages.some((row: Row) => row.id === item.id)) ||
    args.lanes.some((lane: Row) => !stages.some((row: Row) => row.laneKey === lane.key))) throw new Error('حذف مرحله یا مسیر خالی مجاز نیست.');
  const parents = new Map<string,string>();
  const nextTriggers = args.triggers.map((item: Row,index: number) => {
    const { key,name,sourceNodeKey,targetLaneKeys,manualEnabled } = item;
    const original = graph.triggers.find(entry => entry.key === key);
    if ((sourceNodeKey !== null && !stages.some((row: Row) => row.nodeKey === sourceNodeKey))
      || !Array.isArray(targetLaneKeys) || !targetLaneKeys.length || typeof manualEnabled !== 'boolean'
      || (!manualEnabled && !original?.workflowId)) throw new Error('فعال‌کنندهٔ مسیر معتبر نیست.');
    for (const lane of targetLaneKeys) {
      if (!laneKeys.has(lane) || parents.has(lane)) throw new Error('مسیر مقصد نامعتبر یا تکراری است.');
      parents.set(lane,key);
    }
    return { ...original, key,name,sourceNodeKey,targetLaneKeys,manualEnabled,sortOrder:(index+1)*10 };
  });
  for (const link of graph.triggers.filter(item => item.workflowId)) {
    const next = nextTriggers.find((item: Row) => item.key === link.key);
    if (!next || link.sourceNodeKey !== next.sourceNodeKey || link.manualEnabled !== next.manualEnabled
      || JSON.stringify(link.targetLaneKeys) !== JSON.stringify(next.targetLaneKeys)) throw new Error('اتصال گردش‌کار باید حفظ شود.');
  }
  const lanes = args.lanes.map(({ key,name }: Row,index:number) => ({ key,name,sortOrder:(index+1)*10,parentTriggerKey:parents.get(key) || null }));
  const nodes = stages.map((row: Row) => ({ process_node_key: row.nodeKey, process_lane_key: row.laneKey }));
  const next = normalizeProcessGraph({ lanes, triggers: nextTriggers },nodes);
  if (next.triggers.some(t => isProcessGraphConnectionCyclic(next,t.key,t.sourceNodeKey,t.targetLaneKeys,nodes))) {
    throw new Error('اتصال دوری میان مسیرها مجاز نیست.');
  }
  return storage.saveTemplateGraph({ p_org:auth.orgId, p_actor:auth.userId, p_template:template.id, p_expected:template.updated_at,
    p_snapshot:snapshot, p_stages:stages, p_graph:next });
}

export const stageOptionsTool = {
  name:'get_process_stage_options', description:'وضعیت‌ها، فیلدهای سفارشی و نسخهٔ فعالیت مرحله را پیش از تغییر بخوان.',
  inputSchema:{ type:'object',properties:{runId:id,stageId:id},required:['runId','stageId'],additionalProperties:false },
};

export function taskOptions(task:Row,stage:Row,can:(key:string,edit:boolean,value?:unknown)=>boolean) {
  const docs = [task.recurrence_info, task.metadata, stage.metadata];
  const list = (key:string): Row[] => docs.map(doc => doc?.[key]).find(items => Array.isArray(items) && items.length) || [];
  const custom = list('process_task_custom_fields');
  const statuses = list('process_task_status_options');
  const allowed = can('recurrence_info',false);
  const fields = allowed ? custom.filter(f => f?.key && can(f.key,false)).map(f => ({
    key:f.key,label:f.labels?.fa || f.label || f.key,type:f.type,
    requiredForStatus:f.requiredForStatus || f.required_for_status || null,
    editable: !f.readonly && !f.readOnly && can(f.key,true) && can('recurrence_info',true)
      && ['text','long_text','number','price','percentage','checkbox','select','multi_select','date','time','datetime','phone'].includes(f.type),
    options:Array.isArray(f.options) ? f.options.map((o:Row)=>({value:o.value,label:o.label})) : [],
  })) : [];
  return { fields, status:task.status, updatedAt:task.updated_at,
    standard:['todo','in_progress','done','blocked','canceled','review','planned','completed','cancelled'],
    statuses:allowed ? statuses.map(o=>({value:o.value,label:o.label})) : [] };
}

export function validateStageValues(options:ReturnType<typeof taskOptions>,status:string,values:Row) {
  if (!options.standard.includes(status) && !options.statuses.some(item=>item.value===status)) throw new Error('وضعیت مقصد در این فعالیت تعریف نشده است.');
  if (!values || typeof values !== 'object' || Array.isArray(values) || JSON.stringify(values).length>16000) throw new Error('مقادیر اختصاصی معتبر نیست.');
  for (const [key,value] of Object.entries(values)) {
    const f = options.fields.find(field=>field.key===key && field.editable);
    if (!f || ['__proto__','constructor','prototype'].includes(key)) throw new Error('ویرایش این فیلد اختصاصی مجاز نیست.');
    const listed = (v:unknown) => f.options.some((o:Row)=>o.value===v);
    const valid = f.type==='checkbox' ? typeof value==='boolean'
      : ['number','price','percentage'].includes(f.type) ? Number.isFinite(value)
      : f.type==='select' ? listed(value)
      : f.type==='multi_select' ? Array.isArray(value) && value.every(listed)
      : typeof value==='string' && !!value.trim();
    if (!valid || (f.type==='checkbox' && value===false && f.requiredForStatus===status)) throw new Error('مقدار فیلد اختصاصی با نوع یا گزینه‌های آن سازگار نیست.');
  }
}
