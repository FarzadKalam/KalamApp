// @vitest-environment node
import {it,expect,vi} from 'vitest';
import {managedInstagram} from '../supabase/functions/instagram-boxapi/managed';
const id='a'.repeat(36),sessionId='b'.repeat(36);
const context={orgId:'org',userId:'user'};
function fixture(status='ready',remote='original'){
  const central={id:'central',api_key_encrypted:true,wallet_token_encrypted:true,signature_secret_encrypted:true,settings:{wallet_user_id:1}};
  const session={id:sessionId,org_id:'org',created_by:'user',account_id:id,central_provider_id:central.id,status,expires_at:'2099-01-01'};
  const read=vi.fn(async(path:string,options?:RequestInit)=>{
    if(path.startsWith('instagram_providers?'))return [central];
    if(path.startsWith('instagram_accounts?')){
      expect(path).toContain('org_id=eq.org');
      if(options?.method==='PATCH'&&!path.includes('provider_account_id=eq.original'))return [];
      return [{id,central_provider_id:'central'}];
    }
    if(path.startsWith('instagram_connection_sessions?id='))return [session];
    if(options?.method==='POST'){expect(JSON.parse(String(options.body)).account_id).toBe(id);return [session];}
    return [];
  });
  const rpc=vi.fn(async(name:string)=>name==='organization_access_host'?'app.example.org':{enabled:true,available:0});
  const providerRequest=vi.fn(async()=>({data:{account_id:remote,accounts:[{id:remote,expires_at:'2099-01-01'}],
    domain:'https://app.tazesystem.ir',login_redirect_url:'https://app.tazesystem.ir/instagram/callback',instagram_oauth_url:'https://example.org/auth'}}));
  const svc=managedInstagram({read,rpc,providerRequest,json:(_:number,data:unknown)=>data});
  return {read,rpc,call:(body:any)=>svc.handle(new Request('https://example.org'),body,context)};
}
it('renews the same page at full capacity without reserving or buying',async()=>{
  const f=fixture();
  expect(await f.call({action:'begin_connection',reconnectAccountId:id})).toMatchObject({sessionId});
  expect(await f.call({action:'finish_connection',sessionId})).toMatchObject({accountId:id});
  expect(f.rpc.mock.calls.map(x=>x[0])).toEqual(['instagram_connection_capacity','organization_access_host','instagram_connection_capacity']);
});
it('rejects a different page',async()=>{
  await expect(fixture('ready','other').call({action:'finish_connection',sessionId})).rejects.toThrow('مطابقت');
});
it('cancels only pending sessions of this user and rejects cancelled callbacks',async()=>{
  const f=fixture('failed');
  await f.call({action:'begin_connection',cancelSessionId:sessionId});
  expect(f.read.mock.calls[0][0]).toContain('org_id=eq.org&created_by=eq.user&status=in.(ready,reserved)');
  await expect(f.call({action:'finish_connection',sessionId})).rejects.toThrow('منقضی');
});
