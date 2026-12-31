import {supabase} from '../supabaseClient';
import {getSelectedOrganizationId} from './organizationContext';
export type CallContactIdentity={moduleId:'customers'|'suppliers'|'employees';recordId:string;title:string;phone:string;rank?:string;jobTitle?:string;avatarUrl?:string|null};
export type CallContactSection={section:string;moduleId:string;label:string;state:string;count:number|null;offset?:number;hasMore?:boolean;rows:Record<string,any>[]};
export const CALL_CONTACT_SECTION_KEYS=['invoices','purchases','projects','tasks','processes','groups','sms','email','calls'] as const;
export const CALL_CONTACT_SECTION_LABELS:Record<string,string>={invoices:'فاکتورهای فروش و پرداخت‌ها',purchases:'فاکتورهای خرید و پرداخت‌ها',projects:'پروژه‌ها',tasks:'فعالیت‌های مرتبط',processes:'فرآیندها',groups:'گروه‌های پیام‌رسان',sms:'پیامک‌ها',email:'ایمیل‌ها',calls:'تماس‌ها'};
export async function readVoipContactContext(body:Record<string,any>,signal?:AbortSignal){
 const orgId=getSelectedOrganizationId();
 const {data,error}=await supabase.functions.invoke('voip-contact-context',{body,headers:orgId?{'x-organization-id':orgId}:{},signal});
 if(error||!data?.success)throw new Error(data?.message||'بازیابی پروندهٔ مخاطب انجام نشد.');
 return data;
}
/** Exact directory resolution; prioritizes exact normalized phone match and customers > employees > suppliers. */
const normalizeDigitsForMatch = (value: string) => String(value || '').replace(/\D+/g, '').replace(/^0098/, '0').replace(/^98/, '0');
const CONTACT_MODULE_PRIORITY: Record<string, number> = { customers: 0, employees: 1, suppliers: 2 };
export async function resolveVoipContact(phone:string){
 const data=await readVoipContactContext({action:'search',query:phone});
 const candidates=(data.candidates||[]) as CallContactIdentity[];
 if(candidates.length===0)return null;
 if(candidates.length===1)return candidates[0];
 const targetDigits=normalizeDigitsForMatch(phone);
 const exact=candidates.filter(c=>targetDigits && normalizeDigitsForMatch(c.phone)===targetDigits);
 const pool=exact.length?exact:candidates;
 return pool.slice().sort((a,b)=>(CONTACT_MODULE_PRIORITY[a.moduleId]??9)-(CONTACT_MODULE_PRIORITY[b.moduleId]??9))[0]||null;
}
