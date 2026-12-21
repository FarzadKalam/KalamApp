// @ts-nocheck
import { hashToken } from './managed.ts';
import { outboundOperations } from './outbound.ts';
import { safeOrganizationOrigin } from './policy.ts';
const enc=encodeURIComponent;
export async function handleInstagramBridge(req:Request,body:any,{read,providerRequest,json}:any) {
  const token=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');
  if(!token.startsWith('igb_'))throw new Error('دسترسی اتصال استودیو معتبر نیست.');
  const client=(await read(`instagram_bridge_clients?token_hash=eq.${await hashToken(token)}&is_active=eq.true&select=id,org_id&limit=1`))?.[0];
  if(!client)throw new Error('دسترسی اتصال استودیو فعال نیست.');
  const grants=await read(`instagram_bridge_accounts?client_id=eq.${client.id}&org_id=eq.${client.org_id}&select=account_id`);
  if(!grants.length)throw new Error('پیجی برای این اتصال مجاز نشده است.');
  const ids=grants.map(g=>g.account_id).map(enc).join(',');
  const accounts=await read(`instagram_accounts?org_id=eq.${client.org_id}&id=in.(${ids})&select=id,provider_id,provider_account_id,instagram_user_id,username,profile_photo_url,is_active,expires_at`);
  if(body.action==='bridge_accounts') {
    const host=await read(`rpc/organization_access_host`,{method:'POST',body:JSON.stringify({p_org_id:client.org_id})});
    if(!host)throw new Error('دامنهٔ سازمان آماده نیست.');
    const origin=safeOrganizationOrigin(host);
    return json(200,{success:true,connectionsUrl:`${origin}/settings?tab=connections&connection=instagram`,data:accounts.map(a=>({id:a.provider_account_id,local_id:a.id,username:a.username,instagram_user_id:a.instagram_user_id,profile_photo:a.profile_photo_url,is_active:a.is_active,expires_at:a.expires_at}))});
  }
  if(body.action==='bridge_poll') {
    const cursor=/^\d+$/.test(String(body.cursor||'0'))?String(body.cursor||'0'):'0';
    const events=await read(`instagram_webhook_events?org_id=eq.${client.org_id}&account_id=in.(${ids})&event_type=in.(bridge_message,bridge_comment,bridge_metadata)&bridge_seq=gt.${cursor}&select=id,bridge_seq,event_type,account_id,payload,received_at&order=bridge_seq&limit=100`);
    return json(200,{success:true,events,cursor:events.length?String(events.at(-1).bridge_seq):cursor});
  }
  if(body.action==='bridge_operation') {
    const operation=String(body.operation||'');
    const allowed=new Set([...outboundOperations,'list_posts','list_stories','show_profile','follow_status','publish-photo']);
    if(!allowed.has(operation))throw new Error('این عملیات برای اتصال استودیو مجاز نیست.');
    const account=accounts.find(a=>a.provider_account_id===String(body.payload?.account_id||''));
    if(!account)throw new Error('دسترسی به این پیج برای استودیو مجاز نیست.');
    const provider=(await read(`instagram_providers?id=eq.${account.provider_id}&org_id=eq.${client.org_id}&select=*`))?.[0];
    if(!provider)throw new Error('اتصال پیج پیدا نشد.');
    const payload={...body.payload,account_id:account.provider_account_id};
    if(operation==='publish-photo') {
      if(!account.is_active || !provider.is_active)throw new Error('اتصال پیج فعال نیست.');
      if(!['post','story'].includes(payload.content_type) || !account.username)throw new Error('نوع انتشار یا حساب اینستاگرام معتبر نیست.');
      const encoded=String(payload.jpeg||'');
      if(!encoded || encoded.length>3500000)throw new Error('حجم تصویر معتبر نیست.');
      const bytes=Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0));
      if(bytes[0]!==255 || bytes[1]!==216 || bytes[2]!==255)throw new Error('تصویر باید JPEG باشد.');
      const uploaded=await providerRequest(provider,'upload_photo',{username:account.username,bytes});
      const mediaId=uploaded?.data?.id;
      if(typeof mediaId!=='string' || !mediaId)throw new Error('شناسهٔ تصویر از BoxAPI دریافت نشد.');
      const result=await providerRequest(provider,'publish_content',{
        account_id:account.provider_account_id,media_id:mediaId,content_type:payload.content_type,
        ...(payload.content_type==='post' ? {caption:String(payload.caption||'')} : {}),
      });
      if(!result || typeof result!=='object' || result.ok===false || result.error)throw new Error('BoxAPI انتشار را تأیید نکرد.');
      return json(200,{...result,success:true});
    }
    if(outboundOperations.has(operation) && !String(body.requestId||'').trim())throw new Error('شناسهٔ درخواست ارسال لازم است.');
    if(['reply_comment','private_reply'].includes(operation)) {
      const comment=(await read(`instagram_comments?org_id=eq.${client.org_id}&account_id=eq.${account.id}&provider_comment_id=eq.${enc(String(payload.comment_id||''))}&select=id&limit=1`))?.[0];
      if(!comment)throw new Error('کامنت متعلق به این پیج پیدا نشد.');
    }
    const result=await providerRequest(provider,operation,payload,{sourceApp:'studio',requestId:`${client.id}:${String(body.requestId||'')}`});
    return json(200,result);
  }
  throw new Error('درخواست استودیو معتبر نیست.');
}
