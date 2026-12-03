import {extractMessageMedia} from './messageMedia.ts';

const text=(value:unknown)=>String(value??'').trim();
const rows=(value:any):any[]=>Array.isArray(value)?value:Array.isArray(value?.data)?value.data:[];

/** Read-only provider history never becomes an automation/AI input. */
export function normalizeInstagramHistoryMessages(result:any,account:any,conversation:any) {
 const own=new Set([account.instagram_user_id,account.provider_account_id].map(text).filter(Boolean));
 return rows(result?.messages).slice(0,100).flatMap(item=>{
  const sender=text(item.from?.id),recipients=rows(item.to).map(recipient=>text(recipient.id));
  const inbound=!own.has(sender)&&sender===text(conversation.provider_thread_id)&&recipients.some(id=>own.has(id));
  if(!text(item.id)||(!inbound&&(!own.has(sender)||!recipients.includes(text(conversation.provider_thread_id)))))return [];
  const timestamp=Date.parse(item.created_time||item.timestamp||'');if(!Number.isFinite(timestamp))return [];
  const message={...(typeof item.message==='object'?item.message:{text:item.message}),attachments:rows(item.attachments||item.message?.attachments),mid:item.id,
   ...(item.reply_to?{reply_to:item.reply_to}:{}),...(item.is_deleted?{is_deleted:true}:{}),...(item.is_unsupported?{is_unsupported:true}:{})};
  const entry={sender:{id:sender},recipient:{id:inbound?recipients.find(id=>own.has(id)):conversation.provider_thread_id},message,timestamp,history_item:item};
  const media=extractMessageMedia(entry,message,account.username);
  return [{org_id:conversation.org_id,conversation_id:conversation.id,provider_message_id:text(item.id),direction:inbound?'inbound':'outbound',source_app:inbound?null:'instagram',
   content_text:text(message.text||media.title||media.caption)||null,message_type:media.messageType,
   attachment_url:media.attachmentUrl||null,attachment_thumbnail_url:media.attachmentThumbnailUrl||null,shared_permalink:media.sharedPermalink||null,
   shared_media_type:media.sharedMediaType||null,story_interaction_type:media.storyInteractionType,
   metadata:{historical:true},provider_payload:entry,delivery_status:inbound?'received':'sent',created_at:new Date(timestamp).toISOString()}];
 });
}

export function instagramHistory({read,rpc,send,defer}:{read:(path:string,options?:RequestInit)=>Promise<any>;rpc:(name:string,body:any)=>Promise<any>;send:(provider:any,operation:string,body:any)=>Promise<any>;defer?:(work:Promise<unknown>)=>void}) {
 const request=async(provider:any,account:any,conversation:any)=>send(provider,conversation.provider_conversation_id?'conversation_messages':'conversation_conversations',{
  account_id:account.provider_account_id,...(conversation.provider_conversation_id?{conversation_id:conversation.provider_conversation_id}:{user_id:conversation.provider_thread_id}),
 });
 const callback=async(provider:any,account:any,envelope:any)=>{
  const type=text(envelope.event_type);if(!['conversation_conversations','conversation_messages','conversation_message'].includes(type))return;
  const data=envelope.data||{},input=data.request||{};
  if(type==='conversation_message'){
   const mid=text(input.message_id);if(!mid)return;
   const path=`instagram_messages?org_id=eq.${provider.org_id}&provider_message_id=eq.${encodeURIComponent(mid)}&conversation.account_id=eq.${account.id}&select=id,org_id,conversation_id,provider_message_id,provider_payload,metadata,conversation:conversation_id!inner(id,org_id,account_id,provider_thread_id)&limit=1`;
   const row=(await read(path))?.[0],conversation=row?.conversation;
   const requested=Date.parse(row?.metadata?.history_detail_requested_at||'');
   if(!row||conversation?.account_id!==account.id||conversation?.org_id!==provider.org_id||!Number.isFinite(requested)||requested<Date.now()-10*60000)return;
   if(data.success!==true)return;
   const item={...row.provider_payload?.history_item,...data.result};
   if(text(item.id)!==mid)return;
   const normalized=normalizeInstagramHistoryMessages({messages:[item]},account,conversation)[0];if(!normalized)return;
   const fields:any={};
   for(const key of ['content_text','attachment_url','attachment_thumbnail_url','shared_permalink','shared_media_type','story_interaction_type'] as const)if(normalized[key])fields[key]=normalized[key];
   if(normalized.message_type!=='text')fields.message_type=normalized.message_type;
   const previous=typeof row.provider_payload?.message==='object'?row.provider_payload.message:{};
   fields.provider_payload={...row.provider_payload,...normalized.provider_payload,message:{...previous,...normalized.provider_payload.message,
     ...(!normalized.provider_payload.message.text&&previous.text?{text:previous.text}:{}),
     ...(!normalized.provider_payload.message.attachments.length&&previous.attachments?.length?{attachments:previous.attachments}:{})}};
   await read(`instagram_messages?id=eq.${row.id}&org_id=eq.${provider.org_id}`,{method:'PATCH',body:JSON.stringify(fields)});
   return;
  }
  const path=`instagram_conversations?org_id=eq.${provider.org_id}&account_id=eq.${account.id}&`+
   (type==='conversation_conversations'?`provider_thread_id=eq.${encodeURIComponent(text(input.user_id))}`:`provider_conversation_id=eq.${encodeURIComponent(text(input.conversation_id))}`);
  const conversation=(await read(path+'&select=id,org_id,provider_thread_id,provider_conversation_id,history_requested_at&limit=1'))?.[0];
  if(!conversation||!Number.isFinite(Date.parse(conversation.history_requested_at||''))||Date.parse(conversation.history_requested_at)<Date.now()-10*60000)return;
  if(data.success!==true){await read(path,{method:'PATCH',body:JSON.stringify({history_error:'دریافت تاریخچه از اینستاگرام ناموفق بود.'})});return;}
  if(type==='conversation_conversations') {
   const id=text(rows(data.result)[0]?.id);if(!id){await read(path,{method:'PATCH',body:JSON.stringify({history_synced_at:new Date().toISOString(),history_error:'سرویس اینستاگرام برای این مخاطب گفتگویی برنگرداند؛ ممکن است ارتباط قبلی فقط مربوط به کامنت باشد.'})});return;}
   await read(path,{method:'PATCH',body:JSON.stringify({provider_conversation_id:id})});
   await request(provider,account,{...conversation,provider_conversation_id:id});return;
  }
  const messages=normalizeInstagramHistoryMessages(data.result,account,conversation);
  await rpc('instagram_import_history',{p_org:provider.org_id,p_conversation:conversation.id,p_messages:messages});
  // Details are optional and asynchronous. Bound amplification and persist the
  // per-message attempt time so repeated history callbacks cannot fan out again.
  const work=(async()=>{
   const cutoff=encodeURIComponent(new Date(Date.now()-6*3600_000).toISOString());
   const blank:{provider_message_id:string}[]=await read(`instagram_messages?org_id=eq.${provider.org_id}&conversation_id=eq.${conversation.id}&content_text=is.null&attachment_url=is.null&shared_permalink=is.null&or=(metadata->>history_detail_requested_at.is.null,metadata->>history_detail_requested_at.lt.${cutoff})&select=provider_message_id&order=created_at.desc&limit=6`);
   for(let i=0;i<blank.length;i+=2)await Promise.allSettled(blank.slice(i,i+2).map(message=>requestDetail(provider,account,message.provider_message_id,conversation.id,false)));
  })().catch(()=>undefined);
  if(defer)defer(work);else await work;
 };
 const requestDetail=async(provider:any,account:any,mid:string,conversationId:string,explicit=true)=>{
  const claimed=await rpc('instagram_claim_message_details',{p_org:provider.org_id,p_conversation:conversationId,p_mid:mid,p_explicit:explicit});if(!claimed)return false;
  await send(provider,'conversation_message',{account_id:account.provider_account_id,message_id:mid});return true;
 };
 const requestStories=async(provider:any,account:any)=>{
  if(!await rpc('instagram_claim_story_media',{p_org:provider.org_id,p_account:account.id}))return false;
  await send(provider,'list_stories',{account_id:account.provider_account_id,limit:25});return true;
 };
 return {request,callback,requestDetail,requestStories};
}
