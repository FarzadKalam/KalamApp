// @vitest-environment node
import { afterEach,describe,expect,it,vi } from 'vitest';
import { handleInstagramBridge } from '../supabase/functions/instagram-boxapi/bridge';
import { instagramOutbound } from '../supabase/functions/instagram-boxapi/outbound';
import { managedInstagram } from '../supabase/functions/instagram-boxapi/managed';

describe('managed supplier purchases',()=>{
  afterEach(()=>vi.unstubAllGlobals());
  const fixture=()=>{
    const provider={id:'central',org_id:'admin',is_central:true,is_active:true,api_key_encrypted:'key',wallet_token_encrypted:'wallet',signature_secret_encrypted:'signature',settings:{billing_mode:'enterprise',wallet_user_id:42,callback_origin:'https://app.tazesystem.ir'}};
    const read=vi.fn(async(path:string,options?:any)=>{
      if(options?.method==='PATCH')return [];
      if(path.startsWith('instagram_providers?'))return [provider];
      return [];
    });
    const rpc=vi.fn(async(name:string)=>name==='instagram_lock_capacity'?true:name==='instagram_claim_paid_capacity'?false:{id:'session'});
    const providerRequest=vi.fn(async()=>({success:true,data:{domain:'https://app.tazesystem.ir',login_redirect_url:'https://app.tazesystem.ir/instagram/callback',instagram_oauth_url:'https://login.example.test/instagram',user:{phone_number:'+989120000000'}}}));
    const fetch=vi.fn(async()=>new Response(JSON.stringify({success:true,user_id:42,username:'09120000000',data:{page_limit:0,pages_used:0,balance:120000,daily_total:40000}})));
    vi.stubGlobal('fetch',fetch);
    const service=managedInstagram({read,rpc,providerRequest,encrypt:async(v:string)=>v,decrypt:async(v:string)=>v,publicBase:()=>'',json:(status:number,data:any)=>new Response(JSON.stringify(data),{status})});
    return {read,rpc,fetch,providerRequest,service};
  };
  const context={userId:'user',orgId:'org',permissions:{__saas_admin:{edit:true}}};
  const req=new Request('https://api.example.test');
  it('confirms both credentials belong to the same phone before allowing purchase',async()=>{
    const f=fixture();
    const result=await f.service.handle(req,{action:'admin_check',providerId:'central'},context);
    expect(await result.json()).toMatchObject({success:true,health:{remaining_days:3,warning_days:3}});
    expect(f.fetch).toHaveBeenCalledWith('https://boxapi.ir/wallet/v1/page-limit',expect.objectContaining({headers:expect.objectContaining({Authorization:'Bearer wallet'})}));
  });
  it('rejects a wallet belonging to a different provider account',async()=>{
    const f=fixture();
    f.fetch.mockImplementationOnce(async()=>new Response(JSON.stringify({success:true,user_id:42,username:'09350000000',data:{}})));
    await expect(f.service.handle(req,{action:'admin_check',providerId:'central'},context)).rejects.toThrow('مالک کلید');
    expect(f.read.mock.calls.some(([,options])=>options?.method==='PATCH')).toBe(false);
  });
  it('explains the real wallet credential error and stores only a safe actionable message',async()=>{
    const f=fixture();
    f.fetch.mockImplementationOnce(async()=>new Response(JSON.stringify({code:'bpm_invalid_credentials',message:'untrusted upstream text'}),{status:401}));
    await expect(f.service.handle(req,{action:'admin_check',providerId:'central'},context)).rejects.toThrow('توکن بخش «خرید اعتبار»');
    const health=f.read.mock.calls.filter(([,options])=>options?.method==='PATCH').map(([,options])=>JSON.parse(options.body)).find(value=>value.health)?.health;
    expect(health.error).toContain('توکن خرید');
    expect(health.error).not.toContain('untrusted upstream text');
    expect(f.fetch).toHaveBeenCalledTimes(1);
  });
  it('accepts the documented standard response without username and reports an inactive plan without buying',async()=>{
    const f=fixture();
    f.read.mockImplementation(async(path:string,options?:any)=>options?.method==='PATCH'?[]:path.startsWith('instagram_providers?')?[{id:'central',org_id:'admin',is_central:true,is_active:true,wallet_token_encrypted:'wallet',settings:{billing_mode:'standard'}}]:[]);
    f.fetch.mockImplementationOnce(async()=>new Response(JSON.stringify({success:true,user_id:42,data:{balance:250000,instagram_dm_api:{limit:0,used:3,has_plan:false}}})));
    const response=await f.service.handle(req,{action:'admin_check',providerId:'central'},context);
    expect(await response.json()).toMatchObject({success:true,health:{limit:0,used:3,error:expect.stringContaining('اشتراک دایرکت')}});
    const saved=f.read.mock.calls.filter(([,options])=>options?.method==='PATCH').map(([,options])=>JSON.parse(options.body));
    expect(saved).toContainEqual(expect.objectContaining({settings:expect.objectContaining({wallet_user_id:42})}));
    expect(f.fetch).toHaveBeenCalledTimes(1);
    expect(f.fetch.mock.calls[0]?.[0]).toBe('https://boxapi.ir/wallet/v1/status');
  });
  it('records an uncertain purchase before the monetary request and never marks it completed after a timeout',async()=>{
    const f=fixture();
    f.fetch.mockImplementationOnce(async()=>new Response(JSON.stringify({success:true,user_id:42,data:{page_limit:0,pages_used:0}})));
    f.fetch.mockImplementationOnce(async()=>new Response(JSON.stringify({success:true,user_id:42,data:{page_limit:0,pages_used:0}})));
    f.fetch.mockRejectedValueOnce(new Error('timeout'));
    await expect(f.service.handle(req,{action:'begin_connection'},context)).rejects.toThrow('timeout');
    const mutations=f.read.mock.calls.filter(([,options])=>options?.method==='PATCH').map(([,options])=>JSON.parse(options.body));
    expect(mutations).toContainEqual(expect.objectContaining({capacity_operation:expect.objectContaining({status:'uncertain',target:1})}));
    expect(mutations.some(value=>value.capacity_operation?.status==='completed')).toBe(false);
    expect(f.fetch).toHaveBeenCalledTimes(3);
  });
});

describe('scoped Studio transport',()=>{
  const fixture=()=>{
    const providerRequest=vi.fn(async()=>({success:true}));
    const read=vi.fn(async(path:string)=>{
      if(path.startsWith('instagram_bridge_clients?'))return [{id:'client',org_id:'org'}];
      if(path.startsWith('instagram_bridge_accounts?'))return [{account_id:'page'}];
      if(path.startsWith('instagram_accounts?'))return [{id:'page',provider_id:'provider',provider_account_id:'remote'}];
      if(path.startsWith('instagram_providers?'))return [{id:'provider',org_id:'org'}];
      if(path.startsWith('instagram_webhook_events?'))return [];
      if(path==='rpc/organization_access_host')return 'tenant.example.test';
      return [];
    });
    return {read,providerRequest,json:(status:number,data:any)=>new Response(JSON.stringify(data),{status})};
  };
  const request=new Request('https://api.example.test',{headers:{Authorization:'Bearer igb_test'}});
  it('rejects a page not explicitly granted, including the fourth page',async()=>{
    const deps=fixture();
    await expect(handleInstagramBridge(request,{action:'bridge_operation',operation:'send_message',requestId:'request',payload:{account_id:'fourth',recipient_id:'customer',message:'test'}},deps)).rejects.toThrow('دسترسی');
    expect(deps.providerRequest).not.toHaveBeenCalled();
  });
  it('never exposes central credentials or the tenant page list of another org',async()=>{
    const deps=fixture();
    const result=await handleInstagramBridge(request,{action:'bridge_accounts',orgId:'foreign'},deps);
    expect(await result.json()).toMatchObject({success:true,connectionsUrl:'https://tenant.example.test/settings?tab=connections&connection=instagram',data:[{id:'remote'}]});
    expect(deps.read.mock.calls.find(([path])=>path.startsWith('instagram_accounts?'))?.[0]).toContain('org_id=eq.org&id=in.(page)');
  });
  it('assigns source in the server and requires a stable outbound request ID',async()=>{
    const deps=fixture();
    await expect(handleInstagramBridge(request,{action:'bridge_operation',operation:'send_message',payload:{account_id:'remote'}},deps)).rejects.toThrow('شناسه');
    await handleInstagramBridge(request,{action:'bridge_operation',operation:'send_message',requestId:'stable',sourceApp:'tazesystem',payload:{account_id:'remote',message:'test'}},deps);
    expect(deps.providerRequest).toHaveBeenCalledWith(expect.objectContaining({org_id:'org'}),'send_message',expect.any(Object),{sourceApp:'studio',requestId:'client:stable'});
  });
});

describe('durable outbound delivery',()=>{
  const fixture=(inbound:string|null)=>{
    const state:any={id:'job',org_id:'org',account_id:'page',provider_id:'provider',job_type:'send_message',source_app:'studio',status:'queued',payload:{account_id:'remote',recipient_id:'customer',message:'سلام'}};
    const send=vi.fn(async()=>({success:true,data:{message_id:'message'}}));
    const read=vi.fn(async(path:string,options?:any)=>{
      if(path.startsWith('instagram_accounts?'))return [{id:'page',is_active:true}];
      if(path.startsWith('instagram_providers?'))return [{id:'provider',provider_key:'boxapi',org_id:'org',is_active:true}];
      if(path.startsWith('instagram_contacts?'))return [{id:'contact'}];
      if(path.startsWith('instagram_conversations?'))return [{id:'conversation',last_eligible_inbound_at:inbound}];
      if(path.startsWith('instagram_outbound_jobs?')&&options?.method==='PATCH'){Object.assign(state,JSON.parse(options.body));return [state];}
      return [];
    });
    const rpc=vi.fn(async(name:string)=>name==='instagram_claim_outbound');
    return {state,read,rpc,send,service:instagramOutbound({read,rpc,send})};
  };
  it('checks the send window immediately before dispatch',async()=>{
    const f=fixture(new Date(Date.now()-86400001).toISOString());
    await expect(f.service.process(f.state)).rejects.toThrow('مهلت پایان یافته');
    expect(f.send).not.toHaveBeenCalled();
    expect(f.state.status).toBe('failed');
  });
  it('permits explicit human replies only and removes the local authorization marker',async()=>{
    const inbound=new Date(Date.now()-3*86400000).toISOString();
    const setup=()=>{
      const f=fixture(inbound);
      Object.assign(f.state,{source_app:'tazesystem',created_by:'operator'});
      f.state.payload.__human_support=true;
      return f;
    };
    const manual=setup();
    await manual.service.process(manual.state);
    expect(manual.send).toHaveBeenCalledWith(expect.any(Object),'send_message',{account_id:'remote',recipient_id:'customer',message:'سلام',is_echo:true});
    for(const change of [{source_app:'studio'},{created_by:null},{job_type:'send_generic_template'},{automated:true},{gate:true}]) {
      const f=setup();
      if(change.automated)f.state.payload.__automated=true;
      else if(change.gate)f.state.payload.__follow_gate={required:true};
      else Object.assign(f.state,change);
      await expect(f.service.process(f.state)).rejects.toThrow();
      expect(f.send).not.toHaveBeenCalled();
    }
  });
  it('does not release legacy queued sends implicitly',async()=>{
    const f=fixture(new Date().toISOString());
    f.state.isolated_dispatch=null;
    await expect(f.service.process(f.state)).rejects.toThrow('بررسی مدیر');
    expect(f.send).not.toHaveBeenCalled();
    expect(f.rpc).not.toHaveBeenCalled();
  });
  it('holds an uncertain send without replaying it and retains provenance on success',async()=>{
    const f=fixture(new Date().toISOString());
    f.send.mockRejectedValueOnce(new Error('timeout'));
    await expect(f.service.process(f.state)).rejects.toThrow();
    expect(f.state.status).toBe('processing');
    await expect(f.service.process(f.state)).rejects.toThrow();
    expect(f.send).toHaveBeenCalledTimes(1);
    const success=fixture(new Date().toISOString());
    await success.service.process(success.state);
    expect(success.state).toMatchObject({status:'succeeded',source_app:'studio',provider_result:{data:{message_id:'message'}}});
    expect(success.rpc).toHaveBeenCalledWith('instagram_project_outbound',{p_job:'job'});
  });
});
