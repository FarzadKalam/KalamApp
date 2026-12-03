// @vitest-environment node
import {afterEach,describe,expect,it,vi} from 'vitest';
import {createSelectiveEgressFetch,telegramApiBaseUrl} from '../supabase/functions/_shared/selective-egress';
const setup=(config:any={proxyUrl:'http://127.0.0.1:18082'})=>{
 const client={close:vi.fn()},read=vi.fn().mockImplementation(async()=>new Response('ok')),createClient=vi.fn(()=>client);
 return {client,read,createClient,request:createSelectiveEgressFetch(config,{fetch:read as typeof fetch,createClient})};
};
afterEach(()=>vi.unstubAllGlobals());
describe('Selective server egress',()=>{
 it('keeps the existing transport untouched until an operator configures the route',async()=>{
  const f=setup({proxyUrl:''}),init={method:'POST',body:'original-body',headers:{'x-test':'original'},signal:new AbortController().signal};
  await f.request('https://api.telegram.org/bottest/getMe',init);
  expect(f.read).toHaveBeenCalledWith('https://api.telegram.org/bottest/getMe',init);expect(f.createClient).not.toHaveBeenCalled();
 });
 it.each(['https://api.telegram.org/bottest/getMe','https://api.telegram.org/file/bottest/photo.jpg','https://lookaside.fbsbx.com/asset','https://scontent.cdninstagram.com/photo','https://video.fbcdn.net/video','https://www.instagram.com/media'])('uses the selected client for %s',async url=>{
  const f=setup();await f.request(url,{method:'POST',body:'unchanged',headers:{'content-type':'text/plain'}});
  expect(f.createClient).toHaveBeenCalledTimes(1);expect(f.read).toHaveBeenCalledWith(url,expect.objectContaining({client:f.client,body:'unchanged',redirect:'error'}));
 });
 it.each(['https://api.tazesystem.ir/rest/v1/messages','https://tapi.bale.ai/bot/me','https://botapi.rubika.ir/v3/me','https://api.sendbox.chat/api/v1/service/actions/list_stories','https://api.telegram.org.evil.test/bot','https://fbcdn.net.evil.test/media','http://api.telegram.org/bot','https://api.telegram.org:8443/bot','https://api.telegram.org@evil.test/bot'])('never proxies unrelated or lookalike URL %s',async url=>{
  const f=setup();await f.request(url);expect(f.createClient).not.toHaveBeenCalled();expect(f.read).toHaveBeenCalledWith(url,undefined);
 });
 it('keeps private proxy authentication out of the proxy URL and reuses a bounded client',async()=>{
  const f=setup({proxyUrl:'http://operator:private%40test@127.0.0.1:18082'});
  await f.request('https://api.telegram.org/bottest/getMe');await f.request('https://lookaside.fbsbx.com/asset');
  expect(f.createClient).toHaveBeenCalledTimes(1);
  expect(f.createClient).toHaveBeenCalledWith({proxy:{url:'http://127.0.0.1:18082',basicAuth:{username:'operator',password:'private@test'}},poolMaxIdlePerHost:2,poolIdleTimeout:30_000});
 });
 it('preserves the existing manual redirect validation and never automatically follows a proxied redirect',async()=>{
  const f=setup();await f.request('https://lookaside.fbsbx.com/asset',{redirect:'manual'});
  expect(f.read.mock.calls[0][1].redirect).toBe('manual');
  await f.request(new Request('https://api.telegram.org/file/bottest/asset',{redirect:'manual'}));expect(f.read.mock.calls[1][1].redirect).toBe('manual');
  await f.request('https://api.telegram.org/bottest/getMe',{redirect:'follow'});expect(f.read.mock.calls[2][1].redirect).toBe('error');
 });
 it('can enable one service without affecting the other or routing domestic messengers',async()=>{
  const f=setup({proxyUrl:'http://127.0.0.1:18082',services:'telegram'});
  await f.request('https://lookaside.fbsbx.com/asset');expect(f.createClient).not.toHaveBeenCalled();
  await f.request('https://api.telegram.org/bottest/getMe');expect(f.createClient).toHaveBeenCalledTimes(1);
 });
 it('fails closed without a second send or a direct fallback when the tunnel is unavailable',async()=>{
  const f=setup();f.read.mockRejectedValue(new Error('private proxy and bot credentials must not escape'));
  await expect(f.request('https://api.telegram.org/bottest/sendMessage',{method:'POST',body:'message'})).rejects.toThrow('مسیر ارتباطی خارجی');
  expect(f.read).toHaveBeenCalledTimes(1);
 });
 it('does not activate an unsupported proxy protocol or a null client, and keeps unrelated traffic working',async()=>{
  const f=setup({proxyUrl:'socks5h://private-user:secret@127.0.0.1:18082'});
  await f.request('https://tapi.bale.ai/bot/me');await expect(f.request('https://api.telegram.org/bottest/getMe')).rejects.toThrow('مسیر ارتباطی خارجی');
  expect(f.createClient).not.toHaveBeenCalled();expect(f.read).toHaveBeenCalledTimes(1);
  const invalid=setup();invalid.createClient.mockReturnValue(null as any);await expect(invalid.request('https://api.telegram.org/bottest/getMe')).rejects.toThrow();expect(invalid.read).not.toHaveBeenCalled();
 });
 it('preserves timeout classification without leaking the URL or credentials',async()=>{
  const f=setup(),error=new Error('https://private:credential@proxy');error.name='AbortError';f.read.mockRejectedValue(error);
  const result=await f.request('https://api.telegram.org/bottest/getMe').catch(error=>error);
  expect(result.name).toBe('AbortError');expect(result.message).not.toContain('credential');
 });
 it('switches to the official Telegram API only after explicit operator activation',()=>{
  const get=vi.fn().mockReturnValue('');vi.stubGlobal('Deno',{env:{get}});
  expect(telegramApiBaseUrl('https://existing.example.test')).toBe('https://existing.example.test');
  get.mockReturnValue('true');expect(telegramApiBaseUrl('https://existing.example.test')).toBe('https://api.telegram.org');
 });
});
