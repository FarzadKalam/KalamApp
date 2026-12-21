import { supabase } from '../supabaseClient';
import { getSelectedOrganizationId } from './organizationContext';
export const INSTAGRAM_CONNECTIONS_PATH = '/settings?tab=connections&connection=instagram';
export type InstagramCapacity = { unlimited:boolean; enabled:boolean; readonly:boolean; total:number|null; used:number; reserved:number; available:number|null };
export type InstagramConnectionStatus = { capacity:InstagramCapacity; serviceReady:boolean; pending?:Array<{id:string;account_id:string|null;expires_at:string}>; accounts:Array<{id:string;username:string;display_name?:string;is_active:boolean;expires_at?:string}> };
export async function invokeInstagram(body:Record<string,unknown>, publicRequest=false) {
  const org=getSelectedOrganizationId();
  const {data,error}=await supabase.functions.invoke('instagram-boxapi',{body,
    ...(!publicRequest && org ? {headers:{'x-client-info':`kalamapp; org=${org}`}} : {})});
  if(error) {
    let message='ارتباط با سرویس اینستاگرام ناموفق بود.';
    try{message=(await error.context?.json())?.message || message;}catch{/* network error */}
    throw new Error(message);
  }
  if(!data?.success)throw new Error(data?.message || 'درخواست اینستاگرام ناموفق بود.');
  return data;
}
