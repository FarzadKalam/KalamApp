// @ts-nocheck
import { assertDirectWindow } from './policy.ts';
const enc=encodeURIComponent;
export const FOLLOW_CHECK_PREFIX='instagram-follow-check:';

/** Continuations live in the existing durable outbound queue, never in a second automation engine. */
export async function releaseInstagramFollowReplies({read,provider,account,scopedId,following}:any) {
  const contact=(await read(`instagram_contacts?org_id=eq.${enc(provider.org_id)}&account_id=eq.${enc(account.id)}&instagram_scoped_id=eq.${enc(scopedId)}&select=id`))?.[0];
  if(!contact)return 0;
  const conversation=(await read(`instagram_conversations?org_id=eq.${enc(provider.org_id)}&account_id=eq.${enc(account.id)}&contact_id=eq.${enc(contact.id)}&select=last_eligible_inbound_at`))?.[0];
  try {assertDirectWindow(conversation?.last_eligible_inbound_at);}catch{return 0;}
  const jobs=await read(`instagram_outbound_jobs?org_id=eq.${enc(provider.org_id)}&account_id=eq.${enc(account.id)}&status=eq.waiting_follow&payload->>recipient_id=eq.${enc(scopedId)}&select=id,payload&limit=50`);
  let released=0;
  for(const job of jobs) {
    const gate=job.payload?.__follow_gate;
    if(!gate || !Number.isFinite(Date.parse(gate.expires_at)) || Date.parse(gate.expires_at)<=Date.now() || (gate.required && following!==true))continue;
    await read(`instagram_outbound_jobs?id=eq.${enc(job.id)}&org_id=eq.${enc(provider.org_id)}&status=eq.waiting_follow`,
      {method:'PATCH',body:JSON.stringify({status:'queued',available_at:new Date().toISOString(),updated_at:new Date().toISOString()})});
    released++;
  }
  return released;
}
