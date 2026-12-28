import { isCalendarProcessTemplate, normalizeCalendarSchedule } from './ai-content-calendar.ts';
import { buildAiCalendarPresetDrafts, calendarDraftFingerprint } from './ai-calendar-draft-operations.ts';

export const isCalendarActivityIntent = (prompt: string) =>
  /استوری|ریلز?|(?:^|\s)پست(?:\s|‌|$)|تقویم\s*محتوا|فعالیت.{0,30}انتشار|تبلیغ.{0,30}(پخش|چید|بچین)/u.test(prompt)
  && /بچین|چیده|زمان[‌\s]*بندی|منتشر|پخش|ثبت|بساز|ایجاد|اضافه|درمیان|نوبت|برنامه[‌\s]*ریزی/u.test(prompt)
  && !/(تقویم\s*(محتوایی)?\s*(جدید|تازه)|فقط\s*تقویم|ایده\s*بده|چطور|آموزش|کد\s*پست|پست\s*(سفارشی|پیشتاز|مرسوله))/u.test(prompt)
  && /استوری|ریلز?|پست|فعالیت|انتشار|پخش|بچین|نوبت|مرحله/u.test(prompt);

export const uuid = (id: unknown):id is string => typeof id === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

export function expandDates(input:any) {
  const base = normalizeCalendarSchedule(input);
  const repeat = input.repeat ?? {count:1,interval_days:1};
  const {count, interval_days:interval, until, skip_weekdays:skip=[]} = repeat;
  if (!Number.isInteger(count) || count < 1 || count > 100 ||
      !Number.isInteger(interval) || interval < 1 || interval > 366 ||
      !Array.isArray(skip) || skip.some(day=>!Number.isInteger(day)||day<0||day>6) ||
      (until != null && (!/^\d{4}-\d{2}-\d{2}$/.test(until) || !Number.isFinite(Date.parse(until)) ||
        new Date(until).toISOString().slice(0,10)!==until))) throw new Error('قاعدهٔ تکرار یا تاریخ پایان معتبر نیست.');
  const dates = [];
  const shift = (value:string,days:number)=>new Date(Date.parse(value+'Z')+days*86400000).toISOString().slice(0,19);
  for (let day=0; dates.length<count && day<=3660;day+=interval) {
    const start_date=shift(base.start_date,day), due_date=shift(base.due_date,day);
    if (until && due_date.slice(0,10)>until) break;
    if (skip.includes(new Date(start_date+'Z').getUTCDay())) continue;
    dates.push({start_date,due_date});
  }
  if (dates.length!==count) throw new Error('تعداد نوبت‌ها با فاصله، روزهای استثنا و مهلت انتخابی سازگار نیست. بازه یا تعداد را اصلاح کنید.');
  return dates;
}

type Options = {
  calendarId:string; presets:any[]; getTemplate:(id:string)=>Promise<any>;
  can:(module:string, action:'view'|'edit'|'create',field?:string)=>boolean;
  resolveAssignee:(id:string,kind:string)=>Promise<string>;
};

export async function planCalendarActivities(inputs:any[],opts:Options) {
  if (!Array.isArray(inputs) || !inputs.length || inputs.length>100) throw new Error('یک تا صد محتوای تقویم قابل بررسی است.');
  const requireAccess = (module:string, action:'view'|'edit'|'create',field?:string)=>{
    if (!opts.can(module,action,field)) throw new Error('مجوز لازم برای این برنامهٔ تقویم وجود ندارد.');
  };
  requireAccess('content_calendars','view');
  requireAccess('content_calendars','edit');
  requireAccess('process_runs','create');
  for(const key of ['name','start_date','due_date','content_type','content_calendar_id','recurrence_info','process_run_id','process_run_stage_id']) requireAccess('tasks','create',key);
  const groups:any[]=[];
  const seen=new Set<string>();
  let total=0;
  for (const input of inputs) {
    const schedule=normalizeCalendarSchedule(input);
    const dates=expandDates(input);
    const ids=input.template_stage_ids ?? (input.template_stage_id ? [input.template_stage_id] : []);
    if (!Array.isArray(ids) || ids.length>30 || !ids.every(uuid) || new Set(ids).size!==ids.length ||
        (!!input.template_id !== !!ids.length) || (input.template_id && (!uuid(input.template_id) || input.preset_key))) {
      throw new Error('الگو و فهرست مرحله‌های انتخاب‌شده را بررسی کنید.');
    }
    const project=String(input.project_name || '').trim().slice(0,160);
    if (project) {
      for(const key of ['name','content_calendar_id','start_date','due_date']) requireAccess('projects','create',key);
      requireAccess('tasks','create','project_id');
    }
    let stages:any[]=[{name:schedule.name}];
    let source='فعالیت خام';
    if(input.template_id) {
      requireAccess('process_templates','view');
      const template=await opts.getTemplate(input.template_id);
      if (!template || !isCalendarProcessTemplate(template) && !(project && template.is_active!==false &&
        [template.module_id,...(template.module_ids||[])].includes('projects'))) throw new Error('الگو مربوط به تقویم یا پروژه نیست.');
      source=template.name;
      stages=template.stages.filter((s:any)=>ids.includes(s.id)).sort((a:any,b:any)=>a.sort_order-b.sort_order)
        .map((s:any)=>({name:s.stage_name,template_stage_id:s.id,
          assignee:s.default_assignee_id?{type:'user',id:s.default_assignee_id}:s.default_assignee_role_id?{type:'role',id:s.default_assignee_role_id}:null,
          fields:s.metadata?.process_task_custom_fields,values:s.metadata?.process_task_custom_field_values}));
      if(stages.length!==ids.length) throw new Error('یک یا چند مرحله متعلق به این الگو نیست.');
    } else if(input.preset_key) {
      const preset=opts.presets.find(p=>p.key===input.preset_key);
      if(!preset) throw new Error('کارت آماده در دسترس نیست.');
      source=preset.title;
      stages=buildAiCalendarPresetDrafts({...input,draft_id:'preview'},opts.calendarId,preset).map((s:any)=>({
        name:s.stage_name || s.name,fields:s.metadata.process_task_custom_fields,values:s.metadata.process_task_custom_field_values,
      }));
    } else if(input.stages!=null) {
      if(!Array.isArray(input.stages) || input.stages.length>30) throw new Error('مراحل دستی معتبر نیست.');
      stages=input.stages.map((s:any)=>({name:String(s?.name||s?.stage_name||'').trim().slice(0,160),assignee:s.assignee}));
    }
    if(!stages.length || (total+=dates.length*stages.length)>100) throw new Error('هر تأیید باید بین یک تا صد فعالیت داشته باشد.');
    for (const stage of stages) {
      if(!stage.name) throw new Error('عنوان مرحله خالی است.');
      for(const key of Object.keys(stage.values||{})) requireAccess('tasks','create',key);
      const who=input.assignee ?? stage.assignee;
      delete stage.assignee;
      if(who) {
        if(!uuid(who.id)||!['user','role'].includes(who.type)) throw new Error('مسئول انتخابی معتبر نیست.');
        requireAccess('tasks','create',who.type==='role'?'assignee_role_id':'assignee_id');
        const title=await opts.resolveAssignee(who.id,who.type);
        if(!title) throw new Error('مسئول در این سازمان قابل انتخاب نیست.');
        stage.assignee={id:who.id,type:who.type,title};
      }
    }
    for(const date of dates) {
      const signature=JSON.stringify([schedule.name,schedule.content_type,date.start_date,project]);
      if(seen.has(signature)) throw new Error('دو نوبت یکسان در برنامه وجود دارد.');
      seen.add(signature);
      groups.push({name:schedule.name,content_type:schedule.content_type,...date,source,
        template_id:input.template_id||null,project_name:project,stages});
    }
  }
  if(JSON.stringify(groups).length>400000) throw new Error('برنامهٔ تقویم را در چند بخش کوچک‌تر آماده کنید.');
  return {groups,total,fingerprint:await calendarDraftFingerprint([opts.calendarId,groups])};
}

export const CALENDAR_BATCH_GUIDE = 'برای ساخت یک یا چند فعالیت واقعی داخل همین تقویم، به جای ساخت خود تقویم، یک operation از نوع calendar_activity_batch با items بده. هر item شامل name، content_type، start_date و due_date به وقت تهران YYYY-MM-DDTHH:mm و در صورت نیاز assignee:{type:user یا role,id} است. تکرار با repeat:{count,interval_days,skip_weekdays:[5],until:YYYY-MM-DD}، یکشنبه صفر و جمعه ۵، فقط روزهای استثنای خواسته‌شده را حذف کن. برای شش رسانه و ده نوبت شش item با count=10 بده. حداکثر ۱۰۰ فعالیت. برای فعالیت خام هیچ الگو لازم نیست، برای کارت آماده preset_key و stage_values، برای مرحله‌های انتخابی template_id و template_stage_ids واقعی را از read_process_context انتخاب کن. برای پروژه project_name و stages:[{name}] یا مراحل الگو بده. برای پیش‌نویس صریح از schedule_calendar_content استفاده کن. تعداد، مسئول، زمان و مقصد مبهم را بپرس. این کار انتشار خودکار نیست.';
