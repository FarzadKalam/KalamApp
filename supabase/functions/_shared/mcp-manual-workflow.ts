import { evaluateWorkflowConditionWithResolver, evaluateWorkflowConditionCollectionWithResolver } from '../mcp-server/_runtime-deps/workflowConditionRuntime.ts';
import { sha256Hex } from './mcp-oauth.ts';
import type { McpAuthContext, McpStorageAdapter } from './mcp-runtime.ts';

const id = {type:'string',format:'uuid'};
export const manualWorkflowTools = ['preview_record_workflow','run_record_workflow'].map((name,index)=>({
  name, description: index ? 'پس از تأیید صریح کاربر، تغییرهای پیش‌نمایش روی همان رکورد اعمال می‌شود. confirmation را بدون تغییر بده.'
    : 'بررسی شرط‌ها و پیش‌نمایش یک گردش‌کار فعال با اقدام‌های تغییر فیلد ثابتِ همان رکورد. بدون ارسال پیام یا تغییر داده.',
  inputSchema:{type:'object',properties:{workflowId:id,recordId:id,...(index?{confirmation:{type:'string'}}:{})},
    required:['workflowId','recordId',...(index?['confirmation']:[])],additionalProperties:false},
  annotations:{readOnlyHint:!index,destructiveHint:!!index,idempotentHint:!index},
}));

type Row = Record<string,any>;
export async function manualRecordWorkflow(auth:McpAuthContext,storage:McpStorageAdapter,workflow:Row,
  record:Row,table:string,fields:string[],validate:(fields:Row)=>Row,confirmation?:unknown) {
  const scalar = (v:unknown) => ['string','number','boolean'].includes(typeof v) && !String(v).includes('{{');
  const unsupported = () => new Error('اجرای دستی فقط برای شرط‌های مستقیم و مقدار ثابت فیلدهای مجاز همین رکورد پشتیبانی می‌شود.');
  if (!workflow.is_active || workflow.scope_type!=='standard' || workflow.agent_key || workflow.agent_task_config
    || workflow.module_ids?.length || !['on_create','on_upsert'].includes(workflow.trigger_type)
    || !Array.isArray(workflow.actions) || !workflow.actions.length || workflow.actions.length>10
    || !Array.isArray(workflow.conditions_all) || !Array.isArray(workflow.conditions_any)
    || !record.updated_at || !workflow.updated_at) throw unsupported();
  const changes:Row={};
  for (const action of workflow.actions) {
    const cfg = action?.config;
    if (action?.type!=='update_record' || !cfg || cfg.target_scope!=='current_record'
      || Object.keys(cfg).some(k=>!['target_scope','field','value'].includes(k))
      || !scalar(cfg.value) || !fields.includes(cfg.field) || cfg.field in changes) throw unsupported();
    changes[cfg.field]=cfg.value;
  }
  const clean=validate(changes);
  for (const c of [...workflow.conditions_all,...workflow.conditions_any]) {
    if (!fields.includes(c?.field) || !Object.hasOwn(record,c.field) || !scalar(c.value)
      || !['eq','neq','gt','gte','lt','lte','contains','not_contains'].includes(c.operator)) throw unsupported();
  }
  const matches=await evaluateWorkflowConditionCollectionWithResolver({
    conditionsAll:workflow.conditions_all,conditionsAny:workflow.conditions_any,
    evaluate:(condition:any)=>evaluateWorkflowConditionWithResolver({
      condition,resolveValues:async()=>({currentValue:record[condition.field]}),
      evaluateAsyncOperator:async()=>{throw unsupported();},
    }),
  });
  if (!matches) return {matches:false,applied:false};
  const token=await sha256Hex(JSON.stringify([auth.orgId,auth.userId,workflow.id,workflow.updated_at,record.id,record.updated_at,clean]));
  if (confirmation===undefined) return {matches:true,applied:false,changes:clean,confirmation:token};
  if (confirmation!==token) throw new Error('پیش‌نمایش تغییر کرده است. دوباره بررسی کنید.');
  const rows=await storage.patch(table,{org_id:'eq.'+auth.orgId,id:'eq.'+record.id,updated_at:'eq.'+record.updated_at},
    {...clean,updated_at:new Date().toISOString(),updated_by:auth.userId});
  if (rows.length!==1) throw new Error('رکورد تغییر کرده است. دوباره پیش‌نمایش بگیرید.');
  return {matches:true,applied:true,changes:clean};
}
