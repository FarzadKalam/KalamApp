import { supabase } from '../supabaseClient';
import { getSelectedOrganizationId } from './organizationContext';
import { toFaErrorMessage } from './errorMessageFa';
/** Shared by the account cart and contextual add-on purchase surfaces. */
export async function invokeSaasPayment(body:Record<string,unknown>) {
  const orgId=getSelectedOrganizationId();
  const {data,error}=await supabase.functions.invoke('payment-gateway',{body,...(orgId?{headers:{'x-client-info':`kalamapp; org=${orgId}`}}:{})});
  if(error){let payload:{message?:string}|null=null;try{payload=await error.context?.json();}catch{/* non-JSON */}throw new Error(payload?.message||toFaErrorMessage(error,'اتصال به درگاه پرداخت ناموفق بود.'));}
  return data;
}
