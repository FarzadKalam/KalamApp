import {iranMobileE164} from '../supabase/functions/_shared/phone-number';
import {digitsToEnglish} from './persianSearchText';
import {normalizePhoneForStorage,parsePhoneNumber,PHONE_COUNTRIES} from './phoneNumber';
import {normalizeInstagramUsername} from '../shared/instagramIdentity';

export type InstagramDraftMessage={org_id?:string;conversation_id?:string;direction:string;message_type?:string;typed_text?:string|null;content_text?:string|null};

/** Only recent inbound text is inspected. No model call or background inbox scan. */
export function extractInstagramContactPhones(messages:InstagramDraftMessage[]) {
 const phones=new Map<string,'mobile'|'phone'>();
 for(const message of messages.filter(item=>item.direction==='inbound').slice(0,10)) {
  const ownText=message.typed_text??(message.message_type&&message.message_type!=='text'?'':message.content_text);
  const text=digitsToEnglish(ownText).replace(/https?:\/\/\S+|www\.\S+|[\w.+-]+@[\w.-]+/gi,' ')
   .replace(/[\u200c-\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/(شماره|موبایل|تلفن)(?=[+0-9])/g,'$1 ');
  const pattern=/(?<![\p{L}\p{N}_])(?:\+|00)?\d(?:[\t .()\-]*\d){7,14}(?![\p{L}\p{N}_])/gu;
  for(const match of text.matchAll(pattern)) {
   const raw=match[0],context=text.slice(Math.max(0,match.index!-32),match.index);
   const contactLabel=/(?:تماس|تلفن|موبایل|واتساپ|واتس[‌ ]اپ|شماره[‌ ]من|phone|mobile|whatsapp)/i.test(context);
   if(/(?:کد(?:\s+(?:ملی|رهگیری|پیگیری|پستی|سفارش))?|شناسه|فاکتور|سفارش|کارت|پیگیری|بارکد)\s*[:：#-]?\s*$/u.test(context))continue;
   const mobile=iranMobileE164(raw);
   if(mobile){if(!phones.has(mobile))phones.set(mobile,'mobile');continue;}
   const canonical=normalizePhoneForStorage(raw);
   if(/^\+98[1-8]\d{9}$/.test(canonical)&&contactLabel){if(!phones.has(canonical))phones.set(canonical,'phone');continue;}
   if(!/^(?:\+|00)/.test(raw)||!/^\+[1-9]\d{7,14}$/.test(canonical)||canonical.startsWith('+98'))continue;
   const parsed=parsePhoneNumber(raw);
   if(PHONE_COUNTRIES.some(country=>canonical.startsWith('+'+country.dialCode))&&parsed.nationalNumber.replace(/\D/g,'').length>=7)
    if(!phones.has(canonical))phones.set(canonical,'mobile');
  }
 }
 return [...phones].map(([value,kind])=>({value,kind}));
}

export function buildInstagramContactDraft(moduleId:'customers'|'marketing_leads',contact:{name?:string|null;username?:string|null},messages:InstagramDraftMessage[]) {
 const username=normalizeInstagramUsername(contact.username);
 const phones=extractInstagramContactPhones(messages),mobile=phones.find(phone=>phone.kind==='mobile')?.value,phone=phones.find(item=>item.kind==='phone')?.value;
 return moduleId==='customers'
  ?{full_name:contact.name||username||'',instagram_id:username,...(mobile?{mobile_1:mobile}:{}),...(phone?{phone}:{} )}
  :{name:contact.name||username||'',instagram_id:username,source:'instagram',...(mobile||phone?{mobile:mobile||phone}:{})};
}
