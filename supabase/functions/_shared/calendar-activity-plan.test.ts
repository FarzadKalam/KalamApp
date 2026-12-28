// @vitest-environment node
import { expect,it,vi } from 'vitest';
import { expandDates,planCalendarActivities,isCalendarActivityIntent } from './calendar-activity-plan';
import { costPricePlan } from './cost-price-plan';
import { executeMcpTool } from './mcp-runtime';
import { CONTENT_CALENDAR_PRESETS } from './content-calendar-presets';
const id=(n:number)=>'00000000-0000-4000-8000-00000000000'+n;
const item={name:'استوری',content_type:'story',start_date:'2026-12-29T09:30',due_date:'2026-12-29T10:00'};
const opts={calendarId:id(1),presets:CONTENT_CALENDAR_PRESETS,can:()=>true,
  getTemplate:async()=>({module_id:'content_calendars',name:'تولید',stages:[1,2,3].map(n=>({id:id(n),stage_name:'مرحله '+n,sort_order:n}))}),
  resolveAssignee:async()=> 'کاربر'};
it('routes media placements without a current calendar and leaves calendar creation alone',()=>{
  expect(isCalendarActivityIntent('تبلیغ بچین یک روز درمیان استوری ده نوبت پخش بشه')).toBe(true);
  expect(isCalendarActivityIntent('یک تقویم محتوایی جدید بساز')).toBe(false);
});
it('expands six channels to 60 exact times without Fridays and rejects a short window',async()=>{
  const items=Array.from({length:6},(_,n)=>({...item,name:item.name+n,repeat:{count:10,interval_days:2,skip_weekdays:[5],until:'2027-02-04'}}));
  const plan=await planCalendarActivities(items,opts);
  expect(plan.total).toBe(60);
  expect(plan.groups.every(g=>new Date(g.start_date+'Z').getUTCDay()!==5&&g.start_date.includes('09:30'))).toBe(true);
  expect(()=>expandDates({...item,repeat:{...items[0].repeat,until:'2027-01-02'}})).toThrow();
  await expect(planCalendarActivities([item,item],opts)).rejects.toThrow();
});
it('uses only selected source stages, manual projects and presets and checks fields',async()=>{
  const stageItem={...item,template_id:id(4),template_stage_ids:[id(3),id(1)]};
  expect((await planCalendarActivities([stageItem],opts)).groups[0].stages.map((s:any)=>s.template_stage_id)).toEqual([id(1),id(3)]);
  await expect(planCalendarActivities([{...stageItem,template_stage_ids:[id(9)]}],opts)).rejects.toThrow();
  expect((await planCalendarActivities([{...item,project_name:'تولید',stages:[{name:'متن'},{name:'انتشار'}]}],opts)).total).toBe(2);
  const preset=CONTENT_CALENDAR_PRESETS[0];
  expect((await planCalendarActivities([{...item,content_type:preset.contentType,preset_key:preset.key}],opts)).total).toBe(preset.stages.length);
  await expect(planCalendarActivities([item],{...opts,can:(_m:string,_a:string,f?:string)=>f!=='due_date'})).rejects.toThrow();
});
it('uses existing markup including zero, active defaults, derived profit, ambiguous rows',()=>{
  const input={list_id:id(1),product_id:id(2),buy_price:200},product={id:id(2),updated_at:'a'};
  const row={product_id:product.id,buy_price:100,price:125,is_default_sell_price:true};
  const list={id:id(1),status:'active',updated_at:'b',items:[row]};
  expect(costPricePlan(input,list,product).plan).toMatchObject({price:250,sync:true,profit_percentage:25});
  expect(costPricePlan({...input,is_default_sell_price:false},list,product).plan.sync).toBe(false);
  expect(costPricePlan(input,{...list,status:'inactive',items:[{...row,profit_percentage:0}]},product).plan).toMatchObject({price:200,sync:false});
  expect(()=>costPricePlan(input,{...list,items:[row,row]},product)).toThrow();
  expect(()=>costPricePlan({...input,buy_price:-1},list,product)).toThrow();
});
it('binds MCP review to tenant, actor and exact operations; read-only cannot commit',async()=>{
  const auth:any={orgId:id(2),userId:id(3),isOwner:true,permissions:{},moduleSettings:{},scopes:['mcp:read','mcp:write'],
    planContext:{available:true,features:{mcp_access:true,content_calendar:true},enabledModules:{content_calendars:true,tasks:true,process_runs:true}}};
  const storage:any={select:async(t:string)=>t==='content_calendars'?[{id:id(1),org_id:id(2),name:'تقویم'}]:[],commitCalendar:vi.fn()};
  const args={calendar_id:id(1),items:[item]};
  const {confirmation}=await executeMcpTool(auth,storage,'preview_calendar_activities',args);
  const commit=(a:any,items:any[])=>executeMcpTool(a,storage,'commit_calendar_activities',{...args,items,confirmation});
  await expect(commit({...auth,orgId:id(9)},[item])).rejects.toThrow();
  await expect(commit({...auth,userId:id(8)},[item])).rejects.toThrow();
  await expect(commit({...auth,scopes:['mcp:read']},[item])).rejects.toThrow();
  await expect(commit(auth,[{...item,name:'دیگر'}])).rejects.toThrow();
  await commit(auth,[item]);
  expect(storage.commitCalendar).toHaveBeenCalledTimes(1);
});
