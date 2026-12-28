// @ts-nocheck
import { assertDirectWindow, validateInstagramOperation } from './policy.ts';
const enc = encodeURIComponent;
const first = (rows: any) => Array.isArray(rows) ? rows[0] : rows;
export const outboundOperations = new Set(['send_message','send_generic_template','send_attachment','send_image','private_reply','reply_comment']);
export const INSTAGRAM_AUTOMATED_DUPLICATE_WINDOW_MS = 2 * 60 * 1000;
/** Stable identity of what the recipient would see; internal markers are excluded. */
export function instagramOutboundFingerprint(operation:string,payload:any) {
  const body=payload && typeof payload==='object' ? payload : {};
  const normalize=(value:any):any=>Array.isArray(value)?value.map(normalize):value && typeof value==='object'
    ? Object.keys(value).filter(key=>!key.startsWith('__') && key!=='is_echo').sort().reduce((out:any,key)=>{out[key]=normalize(value[key]);return out;},{})
    : typeof value==='string' ? value.trim() : value;
  return JSON.stringify([operation,String(body.recipient_id||''),String(body.comment_id||''),normalize({message:body.message,elements:body.elements,images:body.images,url:body.url||body.attachment_url||body.image_url,attachment_type:body.attachment_type,buttons:body.buttons})]);
}
/** Every sender, including Studio, passes through the same durable queue. A send
 * with an uncertain network result is held for reconciliation, never resent. */
export function instagramOutbound({read,rpc,send}:any) {
  const access = async (provider:any,account:any) => {
    if (!account?.is_active || !provider?.is_active) throw new Error('اتصال پیج فعال نیست.');
    // Preserve working legacy connections during the managed migration.
    if(provider.central_provider_id || provider.is_central) {
      const capacity=await rpc('instagram_connection_capacity',{p_org_id:provider.org_id});
      if (!capacity.enabled || capacity.readonly) throw new Error('اشتراک اینستاگرام سازمان نیازمند تمدید است.');
      if (!capacity.unlimited) {
        const allowed=await read(`instagram_accounts?org_id=eq.${enc(provider.org_id)}&is_active=eq.true&select=id&order=created_at,id&limit=${Math.max(1,Number(capacity.total))}`);
        if(Number(capacity.total)<1 || !allowed.some(a=>a.id===account.id))throw new Error('اعتبار ظرفیت این پیج پایان یافته است.');
      }
    }
  };
  const process = async (job:any) => {
    const patch=(body:any)=>read(`instagram_outbound_jobs?org_id=eq.${enc(job.org_id)}&account_id=eq.${enc(job.account_id)}&id=eq.${enc(job.id)}`,{method:'PATCH',body:JSON.stringify({...body,updated_at:new Date().toISOString()})});
    if(job.status==='succeeded') { await rpc('instagram_project_outbound',{p_job:job.id}); return job.provider_result; }
    if(job.isolated_dispatch===null)throw new Error('این پیام از صف پیشین است و برای جلوگیری از ارسال تکراری به بررسی مدیر نیاز دارد.');
    if(job.status==='failed' && !job.request_started_at) { await patch({status:'queued'}); job.status='queued'; }
    if(job.status!=='queued') throw new Error(job.last_error || 'نتیجهٔ ارسال در حال بررسی است؛ پیام دوباره ارسال نشود.');
    if(await rpc('instagram_claim_outbound',{p_job:job.id})!==true) return {success:true,queued:true};
    let started=false,confirmed=false;
    try {
      const account=first(await read(`instagram_accounts?id=eq.${enc(job.account_id)}&org_id=eq.${enc(job.org_id)}&select=*`));
      const provider=first(await read(`instagram_providers?id=eq.${enc(job.provider_id)}&org_id=eq.${enc(job.org_id)}&select=*`));
      await access(provider,account);
      const body={...job.payload}; delete body.__automated; delete body.__follow_gate; delete body.__forwarded_from; delete body.__human_support;
      validateInstagramOperation(job.job_type,body);
      if(job.job_type==='private_reply') {
        const comment=first(await read(`instagram_comments?org_id=eq.${enc(job.org_id)}&account_id=eq.${enc(account.id)}&provider_comment_id=eq.${enc(body.comment_id)}&select=commented_at`));
        const at=Date.parse(comment?.commented_at||'');
        if(!Number.isFinite(at) || at>Date.now()+60000 || Date.now()-at>=7*86400000)throw new Error('زمان پاسخ خصوصی این کامنت پایان یافته است.');
        const previous=await read(`instagram_outbound_jobs?org_id=eq.${enc(job.org_id)}&account_id=eq.${enc(account.id)}&job_type=eq.private_reply&id=neq.${enc(job.id)}&status=in.(processing,succeeded)&payload->>comment_id=eq.${enc(body.comment_id)}&select=id&limit=1`);
        if(previous.length)throw new Error('پاسخ خصوصی این کامنت قبلاً ارسال شده است.');
      } else if(job.job_type!=='reply_comment') {
        const contact=first(await read(`instagram_contacts?org_id=eq.${enc(job.org_id)}&account_id=eq.${enc(account.id)}&instagram_scoped_id=eq.${enc(body.recipient_id)}&select=id,follow_status,follow_status_checked_at`));
        const conversation=contact && first(await read(`instagram_conversations?org_id=eq.${enc(job.org_id)}&account_id=eq.${enc(account.id)}&contact_id=eq.${enc(contact.id)}&select=last_eligible_inbound_at,id`));
        const humanSupport = provider.provider_key==='boxapi' && job.source_app==='tazesystem' && Boolean(job.created_by)
          && job.payload.__human_support===true && !job.payload.__automated && !job.payload.__follow_gate
          && !job.payload.__forwarded_from && !body.buttons?.length
          && ['send_message','send_attachment','send_image'].includes(job.job_type);
        assertDirectWindow(conversation?.last_eligible_inbound_at,Date.now(),humanSupport);
        if(job.payload.__follow_gate?.required && (contact?.follow_status!=='following' || !(Date.parse(contact.follow_status_checked_at||'')>Date.now()-5*60000))) {
          await patch({status:'waiting_follow',request_started_at:null});
          return {success:true,queued:true,waitingForFollow:true,jobId:job.id};
        }

      }
      // This is a pacing guard, not a promise that an API rate implies spam safety.
      const recent=first(await read(`instagram_outbound_jobs?org_id=eq.${enc(job.org_id)}&account_id=eq.${enc(account.id)}&status=eq.succeeded&select=updated_at&order=updated_at.desc&limit=1`));
      const wait=recent ? 1000-(Date.now()-Date.parse(recent.updated_at)) : 0;
      if(wait>0)await new Promise(resolve=>setTimeout(resolve,wait));
      await patch({request_started_at:new Date().toISOString()}); started=true;
      const response=await send(provider,job.job_type,{...body,...(job.job_type!=='reply_comment'?{is_echo:true}:{})});
      const result={...response,data:{...response?.data,message_id:response?.data?.message_id||response?.message_id||`outbound:${job.id}`}};
      // Persist the provider response before projecting to either inbox.
      await patch({status:'succeeded',provider_result:result,last_error:null});
      confirmed=true;
      await rpc('instagram_project_outbound',{p_job:job.id});
      return result;
    } catch(error) {
      if(!confirmed)await patch({status:started?'processing':'failed',last_error:started?'نتیجهٔ ارسال نیازمند بررسی است؛ ارسال خودکار تکرار نمی‌شود.':String(error?.message||error)});
      throw error;
    }
  };
  return {
    process,
    async enqueue(provider:any,operation:string,body:any,source='tazesystem',requestId='',meta:any={}) {
      const account=first(await read(`instagram_accounts?org_id=eq.${enc(provider.org_id)}&provider_account_id=eq.${enc(body.account_id)}&select=*&limit=1`));
      if(!account || account.provider_id!==provider.id)throw new Error('پیج متعلق به این اتصال نیست.');
      await access(provider,account);
      const idempotencyKey=`${source}:${operation}:${requestId||crypto.randomUUID()}`;
      const previous=first(await read(`instagram_outbound_jobs?org_id=eq.${enc(provider.org_id)}&idempotency_key=eq.${enc(idempotencyKey)}&select=*`));
      if(previous)return previous.status==='waiting_follow'?{success:true,queued:true,waitingForFollow:true,jobId:previous.id}:process(previous);
      // Automations (Studio, workflows) can receive one Instagram event through two channels.
      // An identical automated send to the same person within a short window is never repeated.
      if((source!=='tazesystem' || meta.automated===true) && !meta.followGate) {
        const fingerprint=instagramOutboundFingerprint(operation,body);
        const since=new Date(Date.now()-INSTAGRAM_AUTOMATED_DUPLICATE_WINDOW_MS).toISOString();
        const recent=await read(`instagram_outbound_jobs?org_id=eq.${enc(provider.org_id)}&account_id=eq.${enc(account.id)}&job_type=eq.${enc(operation)}&created_at=gte.${enc(since)}&status=in.(queued,processing,succeeded,waiting_follow)&select=id,payload,status&order=created_at.desc&limit=25`);
        const twin=(Array.isArray(recent)?recent:[]).find((job:any)=>instagramOutboundFingerprint(operation,job.payload)===fingerprint);
        if(twin)return {success:true,duplicate:true,queued:twin.status!=='succeeded',jobId:twin.id};
      }
      const job=first(await read('instagram_outbound_jobs?on_conflict=org_id,idempotency_key',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},
        body:JSON.stringify({org_id:provider.org_id,provider_id:provider.id,account_id:account.id,job_type:operation,created_by:meta.userId||null,payload:{...body,__automated:meta.automated===true,__human_support:meta.humanSupport===true,...(meta.followGate?{__follow_gate:meta.followGate}:{})},...(meta.followGate?{status:'waiting_follow'}:{}),idempotency_key:idempotencyKey,source_app:source})}));
      if(!job)throw new Error('این درخواست قبلاً ثبت شده است؛ وضعیت را بررسی کنید.');
      if(meta.followGate)return {success:true,queued:true,waitingForFollow:true,jobId:job.id};
      return process(job);
    },
    async drain() {
      const started=Date.now();
      await read(`instagram_outbound_jobs?status=eq.processing&request_started_at=is.null&updated_at=lt.${enc(new Date(Date.now()-120000).toISOString())}`,{method:'PATCH',body:JSON.stringify({status:'queued'})});
      await read(`instagram_outbound_jobs?status=eq.waiting_follow&payload->__follow_gate->>expires_at=lt.${enc(new Date().toISOString())}`,{method:'PATCH',body:JSON.stringify({status:'canceled',last_error:'مهلت انتظار پاسخ مخاطب یا تأیید فالو پایان یافته است.'})});
      const projections=await read('instagram_outbound_jobs?status=eq.succeeded&projected_at=is.null&select=id&limit=25');
      for(const job of projections){try{await rpc('instagram_project_outbound',{p_job:job.id});}catch{/* retried next tick */}}
      const jobs=await read(`instagram_outbound_jobs?status=eq.queued&isolated_dispatch=is.true&available_at=lte.${enc(new Date().toISOString())}&select=*&order=created_at,id&limit=25`);
      for(const job of jobs) { if(Date.now()-started>18000)break; try {await process(job);} catch { /* persisted state is authoritative */ } }
      return jobs.length;
    },
  };
}
