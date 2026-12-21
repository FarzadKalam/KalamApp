// @ts-nocheck
// The existing provider rows are the central registry AND the per-org bindings.
import { safeOrganizationOrigin } from './policy.ts';
const enc = encodeURIComponent;
const text = (v: unknown) => String(v ?? '').trim();
const first = (rows: any) => Array.isArray(rows) ? rows[0] : rows;
export const isAdmin = (context: any, edit = false) => context.permissions?.__saas_admin?.edit === true || (!edit && context.permissions?.__saas_admin?.view === true);
export class InstagramWalletError extends Error {
  constructor(status:number,code:string) {
    const messages={
      bpm_invalid_credentials:'توکن خرید کیف پول BoxAPI معتبر نیست. توکن بخش «خرید اعتبار» BoxAPI را در تنظیمات مرکزی ثبت کنید.',
      bpm_not_enterprise:'این حساب BoxAPI سازمانی نیست؛ نوع حساب را «عادی با خرید ماهانه» انتخاب کنید یا حساب BoxAPI را ارتقا دهید.',
      bpm_insufficient_balance:'موجودی کیف پول BoxAPI کافی نیست؛ مدیر اتصال باید کیف پول مرکزی را شارژ کند.',
      bpm_busy:'درخواست دیگری در حساب BoxAPI در حال بررسی است؛ کمی بعد وضعیت را بررسی کنید.',
      bpm_not_registered:'حساب کیف پول هنوز به سرویس اینستاگرام BoxAPI متصل نشده است؛ ثبت حساب را در BoxAPI تکمیل کنید.',
    };
    super(messages[code] || (status===401?messages.bpm_invalid_credentials:status===429?'تعداد تلاش‌های ناموفق در BoxAPI زیاد شده است؛ پنج دقیقه صبر کنید و سپس با توکن خرید صحیح بررسی کنید.':status===403?'دسترسی خرید برای این حساب BoxAPI مجاز نیست؛ نوع حساب و مجوز خرید را بررسی کنید.':'بررسی یا تأمین ظرفیت BoxAPI ناموفق بود؛ مدیر اتصال وضعیت سرویس را بررسی کند.'));
    this.name='InstagramWalletError'; this.status=status; this.code=code;
  }
}
export function managedInstagram(deps: any) {
  const { read, rpc, encrypt, decrypt, providerRequest, publicBase, json } = deps;
  const wallet = async (provider: any, path: string, body?: any) => {
    if (!provider.wallet_token_encrypted) throw new Error('کلید خرید سرویس مرکزی ثبت نشده است.');
    const response = await fetch(`https://boxapi.ir/wallet/v1/${path}`, {
      method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${await decrypt(provider.wallet_token_encrypted)}`, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(25000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.success !== true) throw new InstagramWalletError(response.status,text(result.code));
    if (provider.settings?.wallet_user_id && text(provider.settings.wallet_user_id) !== text(result.user_id)) throw new Error('حساب کیف پول با تنظیمات تأییدشده مطابقت ندارد.');
    return result;
  };
  const providerFor = async (id: string) => first(await read(`instagram_providers?id=eq.${enc(id)}&is_central=eq.true&is_active=eq.true&select=*`));
  const patch = (table: string, filter: string, body: any) => read(`${table}?${filter}`, { method: 'PATCH', body: JSON.stringify(body) });
  const check = async (provider: any) => {
    const info = await providerRequest(provider, 'get_connect_url');
    const origin=provider.settings?.callback_origin || 'https://app.tazesystem.ir';
    if(provider.is_central && (text(info?.data?.domain).replace(/\/$/,'')!==origin || text(info?.data?.login_redirect_url)!==`${origin}/instagram/callback`))throw new Error('دامنه و نشانی بازگشت در BoxAPI با تنظیمات مرکزی مطابقت ندارند.');
    let status;
    try { status=await wallet(provider, provider.settings?.billing_mode === 'enterprise' ? 'page-limit' : 'status'); }
    catch(error) {
      if(error instanceof InstagramWalletError)await patch('instagram_providers',`id=eq.${enc(provider.id)}`,{health:{...provider.health,checked_at:new Date().toISOString(),error:error.message}});
      throw error;
    }
    const connectionPhone=text(info?.data?.user?.phone_number).replace(/\D/g,'').slice(-10);
    const walletPhone=text(status.username).replace(/\D/g,'').slice(-10);
    // /status legitimately omits username. Verify the authenticated wallet ID,
    // pin both identities, and compare phones only when both are supplied.
    const serviceUserId=text(info?.data?.user?.id || info?.data?.id);
    if(!text(status.user_id))throw new Error('هویت حساب کیف پول BoxAPI در پاسخ سرویس تأیید نشد.');
    if(/^\d{10}$/.test(connectionPhone) && /^\d{10}$/.test(walletPhone) && connectionPhone!==walletPhone)throw new Error('مالک کلید اتصال و کیف پول یکسان تأیید نشد؛ کلیدهای همان حساب BoxAPI را وارد کنید.');
    if(provider.settings?.service_user_id && provider.settings.service_user_id!==serviceUserId)throw new Error('هویت اتصال اینستاگرام از آخرین تأیید تغییر کرده است؛ تنظیمات کلید اتصال را دوباره ثبت کنید.');
    if(Array.isArray(info?.data?.accounts) && deps.syncKnownAccounts)await deps.syncKnownAccounts(provider,info.data.accounts);
    const data = status.data || {};
    const daily = Number(data.daily_total || 0);
    const days = daily > 0 ? Number(data.balance || 0) / daily : null;
    const thresholds=(Array.isArray(provider.settings?.warning_days)?provider.settings.warning_days:[7,3,1]).map(Number).filter(n=>n>0&&n<=365).sort((a,b)=>a-b);
    const health = { checked_at: new Date().toISOString(), balance: data.balance, limit: data.page_limit ?? data.instagram_dm_api?.limit,
      used: data.pages_used ?? data.instagram_dm_api?.used, daily_total: daily, daily_unit_price: data.daily_unit_price, remaining_days: days,
      warning_days: days === null ? null : thresholds.find(n=>days<=n) ?? null,
      error:provider.settings?.billing_mode!=='enterprise' && (data.instagram_dm_api?.has_plan===false || data.instagram_dm_api?.is_effectively_active===false)?'اتصال و کیف پول تأیید شدند؛ اشتراک دایرکت BoxAPI فعال نیست و برای اتصال پیج‌ها باید تهیه یا تمدید شود.':null };
    await patch('instagram_providers', `id=eq.${enc(provider.id)}`, { health, settings: { ...provider.settings, wallet_user_id: status.user_id, ...(serviceUserId?{service_user_id:serviceUserId}:{}) } });
    return { health, domain: info?.data?.domain, redirectUrl: info?.data?.login_redirect_url };
  };
  const ensureCapacity = async (provider: any, session: any) => {
    if (!provider.settings?.wallet_user_id) throw new Error('مدیر باید ابتدا سلامت حساب مرکزی را بررسی و تأیید کند.');
    if(session.status==='ready')return false;
    const path=provider.settings?.billing_mode==='enterprise'?'page-limit':'status';
    const current=await wallet(provider,path);
    const claim=async(status:any)=> status.data?.instagram_dm_api?.has_plan===false || status.data?.instagram_dm_api?.is_effectively_active===false ? false : rpc('instagram_claim_paid_capacity',{p_provider:provider.id,p_session:session.id,
      p_limit:Number(status.data?.page_limit??status.data?.instagram_dm_api?.limit??0),
      p_used:Number(status.data?.pages_used??status.data?.instagram_dm_api?.used??0)});
    if(await claim(current)===true)return false;
    const locked = await rpc('instagram_lock_capacity', { p_provider: provider.id, p_token: session.id });
    if (!locked) throw new Error('نتیجهٔ خرید قبلی هنوز تأیید نشده است؛ ظرفیت خریداری‌شدهٔ آزاد قابل استفاده است و خرید تازه پس از بررسی مدیر انجام می‌شود.');
    let monetary = false;
    try {
      const path = provider.settings?.billing_mode === 'enterprise' ? 'page-limit' : 'status';
      const status = await wallet(provider, path);
      const remote = status.data || {};
      const limit = Number(remote.page_limit ?? remote.instagram_dm_api?.limit ?? 0);
      const used = Number(remote.pages_used ?? remote.instagram_dm_api?.used ?? 0);
      if(await claim(status)===true) {
        await patch('instagram_providers',`id=eq.${enc(provider.id)}`,{capacity_operation:{token:session.id,status:'completed'}});
        return false;
      }
      const sessions = await read(`instagram_connection_sessions?central_provider_id=eq.${enc(provider.id)}&id=neq.${enc(session.id)}&status=eq.ready&expires_at=gt.${enc(new Date().toISOString())}&select=id`);
      if (limit < used + sessions.length + 1) {
        const quantity = used + sessions.length + 1 - limit;
        // Persist BEFORE the money request; an ambiguous result is never retried blindly.
        await patch('instagram_providers', `id=eq.${enc(provider.id)}`, { capacity_operation: { token: session.id, status: 'uncertain', before: limit, target: limit + quantity, at: new Date().toISOString() } });
        monetary = true;
        await wallet(provider, path === 'page-limit' ? 'page-limit' : 'purchase', path === 'page-limit'
          ? { action: 'increase', quantity }
          : { api_type: 'instagram_dm_api', mode: limit > 0 ? 'increase' : 'auto', quantity, ...(limit > 0 ? {} : { duration: 'monthly' }) });
      }
      await patch('instagram_connection_sessions', `id=eq.${enc(session.id)}&status=eq.reserved`, { status: 'ready' });
      await patch('instagram_providers', `id=eq.${enc(provider.id)}`, { capacity_operation: { token: session.id, status: 'completed' } });
      return monetary;
    } catch (error) {
      if (!monetary || (error instanceof InstagramWalletError && ['bpm_invalid_credentials','bpm_not_enterprise','bpm_insufficient_balance','bpm_not_registered'].includes(error.code))) await patch('instagram_providers', `id=eq.${enc(provider.id)}`, { capacity_operation: { token: session.id, status: 'failed' } });
      throw error;
    }
  };
  return {
    check,
    async handle(req: Request, body: any, context: any) {
      const action = text(body.action);
      if (action.startsWith('admin_')) {
        if (!isAdmin(context, action !== 'admin_list')) throw new Error('اجازهٔ مدیریت مرکزی اتصال را ندارید.');
        if (action === 'admin_list') {
          const rows = await read('instagram_providers?is_central=eq.true&select=*&order=created_at');
          const accounts = await read('instagram_accounts?central_provider_id=not.is.null&select=id,org_id,username,central_provider_id&order=username&limit=500');
          const clients = await read('instagram_bridge_clients?select=id,org_id,name,is_active&order=created_at');
          const grants = await read('instagram_bridge_accounts?select=client_id,account_id');
          const legacyRows = await read(`instagram_providers?org_id=eq.${enc(context.orgId)}&is_central=eq.false&central_provider_id=is.null&select=id,name,is_active,settings&limit=50`);
          const legacy=legacyRows.map(r=>({id:r.id,name:r.name,isActive:r.is_active,billingMode:r.settings?.billing_mode||'enterprise'}));
          const unresolved=await read('instagram_outbound_jobs?status=eq.processing&request_started_at=not.is.null&select=id,account_id,job_type,source_app,request_started_at,last_error&order=created_at&limit=100');
          return json(200, { success: true, providers: rows.map((r: any) => ({ id:r.id,name:r.name,isActive:r.is_active,
            billingMode:r.settings?.billing_mode || 'enterprise',hasApiKey:!!r.api_key_encrypted,hasWalletToken:!!r.wallet_token_encrypted,hasSignatureSecret:!!r.signature_secret_encrypted,
            warningDays:r.settings?.warning_days||[7,3,1],health:r.health,capacityOperation:r.capacity_operation,webhookUrl:`${publicBase(req)}/functions/v1/instagram-boxapi?provider=${r.id}&secret=${r.webhook_secret}`,
            callbackUrl:`${r.settings?.callback_origin || 'https://app.tazesystem.ir'}/instagram/callback` })), accounts, clients, grants, legacy, unresolved });
        }
        if (action === 'admin_save') {
          let existing = body.providerId ? first(await read(`instagram_providers?id=eq.${enc(text(body.providerId))}&select=*`)) : null;
          if(existing && !existing.is_central && (existing.org_id!==context.orgId || existing.central_provider_id))throw new Error('اجازهٔ ویرایش این اتصال را ندارید.');
          if (body.providerId && !existing) throw new Error('سرویس مرکزی پیدا نشد.');
          if (!text(body.name)) throw new Error('نام سرویس را وارد کنید.');
          const payload = { org_id:existing?.org_id || context.orgId, name:text(body.name),provider_key:'boxapi',is_central:existing?existing.is_central:true,
            is_active:body.isActive === true,settings:{...existing?.settings,billing_mode:body.billingMode === 'standard' ? 'standard' : 'enterprise',
              callback_origin:safeOrganizationOrigin(text(body.callbackOrigin) || 'https://app.tazesystem.ir'),
              warning_days:Array.isArray(body.warningDays)?body.warningDays.map(Number).filter(n=>n>0&&n<=365):existing?.settings?.warning_days||[7,3,1]},
            ...(existing?{}:{created_by:context.userId}),
            ...(text(body.apiKey) ? {api_key_encrypted:await encrypt(text(body.apiKey))} : {}),
            ...(text(body.walletToken) ? {wallet_token_encrypted:await encrypt(text(body.walletToken))} : {}),
            ...(text(body.signatureSecret) ? {signature_secret_encrypted:await encrypt(text(body.signatureSecret))} : {}) };
          if (text(body.walletToken) || text(body.apiKey)) { delete payload.settings.wallet_user_id; delete payload.settings.service_user_id; }
          if (payload.is_active && !(text(body.apiKey) || existing?.api_key_encrypted)) throw new Error('کلید اتصال ثبت نشده است.');
          await read(existing ? `instagram_providers?id=eq.${existing.id}` : 'instagram_providers', {method:existing ? 'PATCH':'POST',body:JSON.stringify(payload)});
          return json(200,{success:true});
        }
        if (action === 'admin_check') {
          const provider = first(await read(`instagram_providers?id=eq.${enc(text(body.providerId))}&is_active=eq.true&select=*`));
          if (!provider || (!provider.is_central && provider.org_id!==context.orgId)) throw new Error('سرویس فعال پیدا نشد.');
          return json(200,{success:true,...await check(provider)});
        }
        if(action==='admin_promote') {
          await rpc('instagram_promote_provider',{p_org_id:context.orgId,p_provider:text(body.providerId)});
          return json(200,{success:true});
        }
        if(action==='admin_resolve_outbound') {
          const job=first(await read(`instagram_outbound_jobs?id=eq.${enc(text(body.jobId))}&status=eq.processing&select=*`));
          if(!job || !job.request_started_at || Date.now()-Date.parse(job.request_started_at)<60000)throw new Error('ارسال هنوز در حال بررسی است؛ کمی بعد تلاش کنید.');
          if(body.outcome==='sent') {
            if(!text(body.providerMessageId))throw new Error('شناسهٔ پیام تأییدشده در گزارش سرویس را وارد کنید.');
            await patch('instagram_outbound_jobs',`id=eq.${job.id}&status=eq.processing`,{status:'succeeded',provider_result:{success:true,data:{message_id:text(body.providerMessageId)}},last_error:null});
            await rpc('instagram_project_outbound',{p_job:job.id});
          } else if(body.outcome==='not_sent') {
            await patch('instagram_outbound_jobs',`id=eq.${job.id}&status=eq.processing`,{status:'queued',request_started_at:null,last_error:null});
          } else throw new Error('نتیجهٔ بررسی معتبر نیست.');
          return json(200,{success:true});
        }
        if (action === 'admin_reconcile') {
          const provider = await providerFor(text(body.providerId)); if (!provider) throw new Error('سرویس پیدا نشد.');
          const operation = provider.capacity_operation;
          if (operation?.status !== 'uncertain') throw new Error('خرید نامشخصی برای بررسی وجود ندارد.');
          const result = await check(provider);
          if (Number(result.health.limit) < Number(operation.target)) throw new Error('نتیجهٔ خرید هنوز تأیید نشده است؛ با پشتیبانی سرویس بررسی کنید.');
          await patch('instagram_providers',`id=eq.${provider.id}`,{capacity_operation:{...operation,status:'completed'}});
          return json(200,{success:true});
        }
        if (action === 'admin_create_bridge') {
          const accountIds = Array.isArray(body.accountIds) ? [...new Set(body.accountIds.map(text))] : [];
          if (!accountIds.length) throw new Error('پیج‌های مجاز را انتخاب کنید.');
          const accounts = await read(`instagram_accounts?id=in.(${accountIds.map(enc).join(',')})&select=id,org_id`);
          if (accounts.length !== accountIds.length || new Set(accounts.map(a=>a.org_id)).size!==1) throw new Error('پیج‌ها باید متعلق به یک سازمان باشند.');
          const orgId=accounts[0].org_id;
          if (await rpc('org_is_saas_admin',{p_org_id:orgId})!==true) throw new Error('اشتراک استودیو فقط برای سازمان داخلی دارای دسترسی SaaS فعال می‌شود.');
          const token = 'igb_' + crypto.randomUUID() + crypto.randomUUID();
          const tokenHash = await hashToken(token);
          const client=first(await read('instagram_bridge_clients',{method:'POST',body:JSON.stringify({org_id:orgId,name:text(body.name)||'استودیو',token_hash:tokenHash})}));
          await read('instagram_bridge_accounts',{method:'POST',body:JSON.stringify(accounts.map(a=>({org_id:orgId,client_id:client.id,account_id:a.id})))});
          return json(200,{success:true,token});
        }
        if (action === 'admin_revoke_bridge') {
          await patch('instagram_bridge_clients',`id=eq.${enc(text(body.clientId))}`,{is_active:false}); return json(200,{success:true});
        }
      }
      if (action === 'connection_status') {
        const capacity=await rpc('instagram_connection_capacity',{p_org_id:context.orgId});
        const accounts=await read(`instagram_accounts?org_id=eq.${enc(context.orgId)}&select=id,username,display_name,is_active,expires_at&order=username`);
        const central=await read('instagram_providers?is_central=eq.true&is_active=eq.true&select=api_key_encrypted,wallet_token_encrypted,signature_secret_encrypted,settings&limit=50');
        const pending=context.userId ? await read(`instagram_connection_sessions?org_id=eq.${enc(context.orgId)}&created_by=eq.${enc(context.userId)}&status=in.(ready,reserved)&expires_at=gt.${enc(new Date().toISOString())}&select=id,account_id,expires_at`):[];
        return json(200,{success:true,capacity,accounts,pending,serviceReady:central.some(p=>p.api_key_encrypted&&p.wallet_token_encrypted&&p.signature_secret_encrypted&&p.settings?.wallet_user_id)});
      }
      if (action === 'begin_connection') {
        if (!context.userId || context.isService) throw new Error('برای اتصال پیج وارد حساب خود شوید.');
        if(body.cancelSessionId){
          const id=text(body.cancelSessionId);
          if(!/^[a-f0-9-]{36}$/i.test(id))throw new Error('درخواست معتبر نیست.');
          await patch('instagram_connection_sessions',`id=eq.${enc(id)}&org_id=eq.${enc(context.orgId)}&created_by=eq.${enc(context.userId)}&status=in.(ready,reserved)`,{status:'failed'});
          return json(200,{success:true,cancelled:true});
        }
        const reconnectId=text(body.reconnectAccountId);
        if(reconnectId && !/^[a-f0-9-]{36}$/i.test(reconnectId))throw new Error('شناسه پیج معتبر نیست.');
        const existing=reconnectId ? first(await read(`instagram_accounts?org_id=eq.${enc(context.orgId)}&id=eq.${enc(reconnectId)}&is_active=eq.true&select=id,central_provider_id`)) : null;
        if(reconnectId && !existing?.central_provider_id)throw new Error('پیج فعال سازمان پیدا نشد.');
        const candidates=await read('instagram_providers?is_central=eq.true&is_active=eq.true&select=*&order=created_at&limit=50');
        const central=candidates.find(p=>(!existing || existing.central_provider_id===p.id)&&p.api_key_encrypted&&p.wallet_token_encrypted&&p.signature_secret_encrypted&&p.settings?.wallet_user_id);
        if (!central || !central.signature_secret_encrypted) throw new Error('سرویس مرکزی هنوز آمادهٔ اتصال نیست.');
        let session;
        if(existing){
          const capacity=await rpc('instagram_connection_capacity',{p_org_id:context.orgId});
          if(!capacity.enabled || capacity.readonly)throw new Error('اشتراک اینستاگرام سازمان را تمدید کنید.');
          // A renewal is bound to the original local page throughout OAuth.
          const scope={org_id:context.orgId,created_by:context.userId,central_provider_id:central.id,account_id:existing.id};
          const filter=Object.entries(scope).map(([k,v])=>`${k}=eq.${enc(v)}`).join('&');
          session=first(await read(`instagram_connection_sessions?${filter}&status=eq.ready&expires_at=gt.${enc(new Date().toISOString())}&order=created_at.desc&limit=1`));
          if(!session)session=first(await read('instagram_connection_sessions?select=id',{
            method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({...scope,status:'ready'})
          }));
        }else{
          session=await rpc('instagram_reserve_connection',{p_org_id:context.orgId,p_user_id:context.userId,p_central_id:central.id});
          if(session.account_id)throw new Error('ابتدا اتصال مجدد در حال انجام را تکمیل کنید.');
        }
        try {
          const info=await providerRequest(central,'get_connect_url');
          const origin=central.settings?.callback_origin || 'https://app.tazesystem.ir';
          if(text(info?.data?.domain).replace(/\/$/,'')!==origin || text(info?.data?.login_redirect_url)!==`${origin}/instagram/callback`)throw new Error('نشانی بازگشت سرویس مرکزی هنوز تأیید نشده است.');
          const connect=new URL(info?.data?.instagram_oauth_url);
          if(connect.protocol!=='https:')throw new Error('نشانی ورود سرویس معتبر نیست.');
          const purchased=!existing && await ensureCapacity(central,session);
          if(purchased && deps.syncKnownAccounts) {
            // Refresh existing pages after renewal without making metadata sync
            // failure repeat or invalidate a confirmed monetary operation.
            try {const updated=await providerRequest(central,'get_connect_url');if(Array.isArray(updated?.data?.accounts))await deps.syncKnownAccounts(central,updated.data.accounts);}catch{/* hourly maintenance retries metadata only */}
          }
          connect.searchParams.set('id',session.id);
          return json(200,{success:true,sessionId:session.id,connectUrl:connect.toString()});
        } catch(error) {
          // Keep the same reservation resumable until expiry; retries must not buy another slot.
          throw error;
        }
      }
      if (action === 'finish_connection' || action === 'callback_destination') {
        const sessionId=text(body.sessionId);
        if(!/^[\da-f-]{36}$/i.test(sessionId)) throw new Error('درخواست اتصال معتبر نیست.');
        const session=first(await read(`instagram_connection_sessions?id=eq.${enc(sessionId)}&select=*`));
        if (!session || session.status==="failed" || Date.parse(session.expires_at)<=Date.now()) throw new Error('درخواست اتصال منقضی شده است.');
        const host=await rpc('organization_access_host',{p_org_id:session.org_id});
        if (!host) throw new Error('دامنهٔ سازمان هنوز آماده نیست.');
        const returnUrl=`${safeOrganizationOrigin(host)}/settings?tab=connections&connection=instagram&instagram_session=${enc(session.id)}`;
        if(action==='callback_destination') return json(200,{success:true,returnUrl});
        if(session.org_id!==context.orgId || session.created_by!==context.userId) throw new Error('درخواست متعلق به حساب این سازمان نیست.');
        if(session.status==='completed')return json(200,{success:true,accountId:session.account_id});
        const central=await providerFor(session.central_provider_id);
        if(!central)throw new Error('اتصال مرکزی غیرفعال است.');
        const status=await providerRequest(central,'oauth_status',{id:session.id});
        const data=status.data || status;
        const accountId=text(data.account_id || data.account?.id);
        const state=text(data.status || status.status);
        if(!accountId || (state && !['success','connected','completed','authorized'].includes(state)))throw new Error('اتصال هنوز تأیید نشده است؛ پس از ورود اینستاگرام دوباره بررسی کنید.');
        const info=await providerRequest(central,'get_connect_url');
        const account=(info?.data?.accounts||[]).find(a=>text(a.id)===accountId);
        if(!account)throw new Error('پیج تأییدشده در سرویس پیدا نشد.');
        if(session.account_id){
          const capacity=await rpc('instagram_connection_capacity',{p_org_id:context.orgId});
          if(!capacity.enabled || capacity.readonly)throw new Error('اشتراک اینستاگرام سازمان را تمدید کنید.');
          if(session.status!=='ready' || account.is_active===false || (account.expires_at && !(Date.parse(account.expires_at)>Date.now())))
            throw new Error('اعتبار پیج هنوز تمدید نشده است. ورود به اینستاگرام را بررسی کنید.');
          const filter=`org_id=eq.${enc(context.orgId)}&id=eq.${enc(session.account_id)}&central_provider_id=eq.${enc(central.id)}&provider_account_id=eq.${enc(accountId)}&is_active=eq.true`;
          const updated=first(await read(`instagram_accounts?${filter}&select=id`,{
            method:'PATCH',headers:{Prefer:'return=representation'},
            body:JSON.stringify({expires_at:account.expires_at||null,last_synced_at:new Date().toISOString()})
          }));
          if(!updated)throw new Error('پیج انتخابی با پیج قبلی مطابقت ندارد. با همان پیج وارد شوید.');
          await patch('instagram_connection_sessions',`id=eq.${enc(session.id)}&status=eq.ready`,{status:'completed'});
          return json(200,{success:true,accountId:updated.id});
        }
        const saved=await rpc('instagram_finish_connection',{p_session:session.id,p_org_id:context.orgId,p_user_id:context.userId,p_account:account});
        return json(200,{success:true,accountId:saved});
      }
      return null;
    },
  };
}
export async function hashToken(value: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
}
