import { buildTaskPayloadFromContentIdea } from './content-idea-task.ts';
import { calendarDraftFingerprint } from './ai-calendar-draft-operations.ts';
import { planCalendarActivities, uuid } from './calendar-activity-plan.ts';
import type { McpAuthContext, McpStorageAdapter } from './mcp-runtime.ts';

type Row = Record<string, any>;
type Options = Parameters<typeof planCalendarActivities>[1];
const id = { type: 'string', format: 'uuid' };
const localTime = { type: 'string', description: 'زمان تهران، YYYY-MM-DDTHH:mm' };
const assignee = { type: 'object', properties: { type: { enum: ['user','role'] }, id },
  required: ['type','id'], additionalProperties: false };
const properties = {
  idea_id: id, start_date: localTime, due_date: localTime, assignee,
  preset_key: { type: 'string' }, stage_values: { type: 'object' },
  template_id: id, template_stage_ids: { type: 'array', items: id, minItems: 1, maxItems: 30 },
  stages: { type:'array', minItems:1, maxItems:30, items:{type:'object',properties:{
    name:{type:'string'}, assignee }, required:['name'],additionalProperties:false} },
};
export const calendarIdeaTools = ['preview_calendar_ideas','commit_calendar_ideas'].map((name,index)=>({
  name, description: index
    ? 'پس از تأیید صریح کاربر، همان calendar_id و items و confirmation را بفرست. فرآیند و فعالیت‌ها ثبت و ایده‌ها برنامه‌ریزی می‌شوند. محتوا منتشر نمی‌شود.'
    : 'از query_records در content_calendar_ideas ایده‌های approved همان تقویم را انتخاب کن. هر ایده یک فرآیند است. زمان پیش‌فرض تاریخ هدف ساعت ۱۰ تا ۱۱ تهران است. برای چند مرحله از کارت آماده یا مراحل الگو یا مراحل دستی استفاده کن.',
  inputSchema: { type:'object',properties:{ calendar_id:id,items:{type:'array',minItems:1,maxItems:100,
    items:{type:'object',properties,required:['idea_id'],additionalProperties:false}},
    ...(index ? {confirmation:{type:'string'}} : {}) },
    required:['calendar_id','items',...(index ? ['confirmation']:[])],additionalProperties:false },
  annotations:{readOnlyHint:!index,destructiveHint:false,idempotentHint:true,openWorldHint:false},
}));

const ideas = 'content_calendar_ideas';
export function canPlanIdeas(can:Options['can']) {
  return can('content_calendars','edit') && ['name','status','start_date','end_date'].every(key=>can('content_calendars','view',key)) && can('process_runs','create') && can('tasks','create')
    && ['status','related_task_id','target_date'].every(key=>can(ideas,'edit',key))
    && ['name','content_calendar_id','content_type','priority'].every(key=>can(ideas,'view',key))
    && ['priority','name','status','start_date','due_date','content_type','content_calendar_id',
      'recurrence_info','process_run_id','process_run_stage_id'].every(key=>can('tasks','create',key));
}

export async function convertCalendarIdeas(
  auth:McpAuthContext, storage:McpStorageAdapter, calendar:Row, args:Row, commit:boolean,
  options:Options, allowed:(module:string,row:Row)=>boolean,
) {
  const { can, calendarId } = options;
  if (!canPlanIdeas(can) || !calendar.updated_at || !['active','draft'].includes(calendar.status)) {
    throw new Error('تقویم یا مجوز برنامه‌ریزی ایده‌ها در دسترس نیست.');
  }
  const items:Row[]=args.items;
  if (!Array.isArray(items) || items.length<1 || items.length>100 || items.some(item=>!uuid(item?.idea_id)
    || Object.keys(item).some(key=>!Object.hasOwn(properties,key)))) throw new Error('یک تا صد ایده با شناسهٔ معتبر انتخاب کنید.');
  const ids=items.map(item=>item.idea_id.toLowerCase());
  if (new Set(ids).size!==ids.length) throw new Error('هر ایده را فقط یک بار انتخاب کنید.');
  const rows=await storage.select(ideas,{org_id:'eq.'+auth.orgId,content_calendar_id:'eq.'+calendarId,
    status:'eq.approved',related_task_id:'is.null',id:'in.('+ids.join(',')+')',select:'*',limit:ids.length});
  const sources:Row[]=[];
  const inputs=items.map((item,index)=>{
    const row=rows.find(r=>r.id===ids[index]);
    if (!row || !allowed(ideas,row) || row.content_calendar_id!==calendarId || row.status!=='approved'
      || row.related_task_id || !row.updated_at || !row.name?.trim()) {
      throw new Error('ایدهٔ ردیف '+(index+1)+' تأیید نشده، قبلاً برنامه‌ریزی شده یا خارج از دسترسی این تقویم است.');
    }
    if (row.name.trim().length>160) throw new Error('عنوان ایده باید حداکثر ۱۶۰ نویسه باشد.');
    const explicit=item.start_date!==undefined || item.due_date!==undefined;
    if (explicit ? !item.start_date || !item.due_date : !row.target_date) {
      throw new Error('برای «'+row.name+'» زمان شروع و پایان را مشخص کنید.');
    }
    if ([item.preset_key,item.template_id,item.stages].filter(Boolean).length>1 || (item.stage_values && !item.preset_key)
      || (item.stages && (!Array.isArray(item.stages) || item.stages.some((stage:Row)=>!stage?.name?.trim())))) {
      throw new Error('فقط یک روش ساخت مرحله برای هر ایده انتخاب کنید.');
    }
    const briefFields=['hook','description','reference_url'];
    const includeBrief=can('tasks','create','description') && briefFields.every(key=>can(ideas,'view',key));
    const data=buildTaskPayloadFromContentIdea({...row,id:row.id,...(includeBrief ? {} : {hook:null,description:null,reference_url:null})});
    const start=explicit ? item.start_date : data.start_date;
    const due=explicit ? item.due_date : data.due_date;
    if (typeof start!=='string' || typeof due!=='string' || (calendar.start_date && start.slice(0,10)<calendar.start_date)
      || (calendar.end_date && due.slice(0,10)>calendar.end_date)) throw new Error('زمان فعالیت باید داخل بازهٔ تقویم باشد.');
    const sourceAssignee=['assignee_type','assignee_id','assignee_role_id'].every(key=>can(ideas,'view',key))
      ? row.assignee_type==='role' && row.assignee_role_id ? {type:'role',id:row.assignee_role_id}
        : row.assignee_id ? {type:'user',id:row.assignee_id} : undefined
      : undefined;
    const assign=item.assignee || sourceAssignee;
    if (item.stages?.some((stage:Row)=>stage.assignee) && item.assignee) throw new Error('مسئول را برای کل ایده یا جداگانه برای مرحله‌ها تعیین کنید.');
    const stages=item.stages?.map((stage:Row)=>({name:stage.name,assignee:stage.assignee || assign}));
    sources.push({id:row.id,updated_at:row.updated_at,priority:data.priority,brief:data.description});
    return {name:data.name,content_type:data.content_type,start_date:start,due_date:due,
      preset_key:item.preset_key,stage_values:item.stage_values,template_id:item.template_id,
      template_stage_ids:item.template_stage_ids,stages,assignee:stages ? undefined : (item.assignee || (item.template_id ? undefined : assign))};
  });
  const plan=await planCalendarActivities(inputs,options);
  const groups=plan.groups.map((group,index)=>({...group,idea:sources[index]}));
  if (JSON.stringify(groups).length>400000) throw new Error('ایده‌ها را در چند دستهٔ کوچک‌تر برنامه‌ریزی کنید.');
  const key=await calendarDraftFingerprint(['calendar-ideas-v1',calendarId,calendar.updated_at,groups]);
  const confirmation=await calendarDraftFingerprint([auth.orgId,auth.userId,key]);
  if (!commit) return {calendar:calendar.name,confirmation,totalIdeas:groups.length,totalTasks:plan.total,
    timezone:'Asia/Tehran',nextStatus:'scheduled',linkedStage:'first',publishes:false,
    groups:groups.map(({idea,stages,name,content_type,start_date,due_date,source})=>({
      idea_id:idea.id,name,content_type,start_date,due_date,source,priority:idea.priority,copyBrief:!!idea.brief,
      stages:stages.map((stage:Row)=>({name:stage.name,assignee:stage.assignee?.title || null})),
    }))};
  if (!storage.commitCalendarIdeas || args.confirmation!==confirmation) throw new Error('ایده یا برنامه تغییر کرده است. پیش‌نمایش جدید را تأیید کنید.');
  return storage.commitCalendarIdeas({p_org:auth.orgId,p_actor:auth.userId,p_calendar:calendarId,
    p_version:calendar.updated_at,p_key:key,p_groups:groups});
}
