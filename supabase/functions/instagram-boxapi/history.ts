import {extractMessageMedia} from './messageMedia.ts';

const text=(value:unknown)=>String(value??'').trim();
const rows=(value:any):any[]=>Array.isArray(value)?value:Array.isArray(value?.data)?value.data:[];

/** Read-only provider history never becomes an automation/AI input. */
export function normalizeInstagramHistoryMessages(result:any,account:any,conversation:any) {
 const own=new Set([account.instagram_user_id,account.provider_account_id].map(text).filter(Boolean));
 return rows(result?.messages).slice(0,100).flatMap(item=>{
  const sender=text(item.from?.id),recipients=rows(item.to).map(recipient=>text(recipient.id));
  const inbound=!own.has(sender)&&sender===text(conversation.provider_thread_id);
  if(!text(item.id)||(!inbound&&(!own.has(sender)||!recipients.includes(text(conversation.provider_thread_id)))))return [];
  const timestamp=Date.parse(item.created_time||item.timestamp||'');if(!Number.isFinite(timestamp))return [];
  const message={...(typeof item.message==='object'?item.message:{text:item.message}),attachments:rows(item.attachments),mid:item.id};
  const entry={sender:{id:sender},recipient:{id:inbound?[...own][0]:conversation.provider_thread_id},message,timestamp};
  const media=extractMessageMedia(entry,message,account.username);
  return [{org_id:conversation.org_id,conversation_id:conversation.id,provider_message_id:text(item.id),direction:inbound?'inbound':'outbound',source_app:inbound?null:'instagram',
   content_text:text(message.text||media.title||media.caption)||null,message_type:media.messageType,
   attachment_url:media.attachmentUrl||null,attachment_thumbnail_url:media.attachmentThumbnailUrl||null,shared_permalink:media.sharedPermalink||null,
   shared_media_type:media.sharedMediaType||null,story_interaction_type:media.storyInteractionType,
   metadata:{historical:true},provider_payload:entry,delivery_status:inbound?'received':'sent',created_at:new Date(timestamp).toISOString()}];
 });
}

export function instagramHistory({read,rpc,send}:{read:(path:string,options?:RequestInit)=>Promise<any>;rpc:(name:string,body:any)=>Promise<any>;send:(provider:any,operation:string,body:any)=>Promise<any>}) {
 const request=async(provider:any,account:any,conversation:any)=>send(provider,conversation.provider_conversation_id?'conversation_messages':'conversation_conversations',{
  account_id:account.provider_account_id,...(conversation.provider_conversation_id?{conversation_id:conversation.provider_conversation_id}:{user_id:conversation.provider_thread_id}),
 });
 const callback=async(provider:any,account:any,envelope:any)=>{
  const type=text(envelope.event_type);if(!['conversation_conversations','conversation_messages'].includes(type))return;
  const data=envelope.data||{},input=data.request||{};
  const path=`instagram_conversations?org_id=eq.${provider.org_id}&account_id=eq.${account.id}&`+
   (type==='conversation_conversations'?`provider_thread_id=eq.${encodeURIComponent(text(input.user_id))}`:`provider_conversation_id=eq.${encodeURIComponent(text(input.conversation_id))}`);
  const conversation=(await read(path+'&select=id,org_id,provider_thread_id,provider_conversation_id,history_requested_at&limit=1'))?.[0];
  if(!conversation||!Number.isFinite(Date.parse(conversation.history_requested_at||''))||Date.parse(conversation.history_requested_at)<Date.now()-10*60000)return;
  if(data.success!==true){await read(path,{method:'PATCH',body:JSON.stringify({history_error:'دریافت تاریخچه از اینستاگرام ناموفق بود.'})});return;}
  if(type==='conversation_conversations') {
   const id=text(rows(data.result)[0]?.id);if(!id)return;
   await read(path,{method:'PATCH',body:JSON.stringify({provider_conversation_id:id})});
   await request(provider,account,{...conversation,provider_conversation_id:id});return;
  }
  const messages=normalizeInstagramHistoryMessages(data.result,account,conversation);
  await rpc('instagram_import_history',{p_org:provider.org_id,p_conversation:conversation.id,p_messages:messages});
 };
 return {request,callback};
}
