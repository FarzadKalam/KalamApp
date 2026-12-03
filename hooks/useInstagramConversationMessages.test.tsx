import React from 'react';
import {act,renderHook,waitFor} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({calls:[] as any[],respond:vi.fn()}));
vi.mock('../supabaseClient',()=>({supabase:{from:()=>{
 const params:any={};const chain:any={select:()=>chain,eq:(k:string,v:string)=>{params[k]=v;return chain;},order:()=>chain,limit:()=>chain,
  or:(value:string)=>{params.cursor=value;return chain;},abortSignal:()=>{mocks.calls.push(params);return Promise.resolve(mocks.respond(params)).then((result:any)=>({...result,data:result.data?.map((row:any)=>({...row,org_id:row.org_id??params.org_id,conversation_id:row.conversation_id??params.conversation_id}))}));}};return chain;
}}}));
import {useInstagramConversationMessages} from './useInstagramConversationMessages';
const row=(id:string)=>({id,direction:'inbound',message_type:'text',created_at:'2026-12-03T10:00:00Z',content_text:id});
function setup(initial='a'){
 const client=new QueryClient({defaultOptions:{queries:{retry:false,keepPreviousData:true}}});
 const wrapper=({children}:{children:React.ReactNode})=><QueryClientProvider client={client}>{children}</QueryClientProvider>;
 return renderHook(({conversation,user})=>useInstagramConversationMessages('org',user,conversation),{wrapper,initialProps:{conversation:initial,user:'viewer'}});
}
beforeEach(()=>{mocks.calls.length=0;mocks.respond.mockReset();});
describe('Instagram conversation loading',()=>{
 it('reuses a fresh conversation cache and separates viewers',async()=>{
  mocks.respond.mockImplementation(async p=>({data:[row(p.conversation_id)],error:null}));
  const hook=setup();await waitFor(()=>expect(hook.result.current.messages[0]?.id).toBe('a'));
  hook.rerender({conversation:'b',user:'viewer'});await waitFor(()=>expect(hook.result.current.messages[0]?.id).toBe('b'));
  hook.rerender({conversation:'a',user:'viewer'});expect(hook.result.current.messages[0]?.id).toBe('a');
  expect(mocks.calls.filter(p=>p.conversation_id==='a')).toHaveLength(1);
  hook.rerender({conversation:'a',user:'other-viewer'});await waitFor(()=>expect(mocks.calls.filter(p=>p.conversation_id==='a')).toHaveLength(2));
  hook.unmount();
 });
 it('does not let a late response replace the currently selected conversation',async()=>{
  let finish:(value:any)=>void=()=>{};
  mocks.respond.mockImplementation(p=>p.conversation_id==='a'?new Promise(resolve=>{finish=resolve;}):Promise.resolve({data:[row('b')],error:null}));
  const hook=setup();await waitFor(()=>expect(mocks.calls).toHaveLength(1));
  hook.rerender({conversation:'b',user:'viewer'});await waitFor(()=>expect(hook.result.current.messages[0]?.id).toBe('b'));
  await act(async()=>{finish({data:[row('a')],error:null});});
  expect(hook.result.current.messages.map(item=>item.id)).toEqual(['b']);hook.unmount();
 });
 it('fails closed if a transport response contains a different organization or conversation',async()=>{
  mocks.respond.mockResolvedValue({data:[{...row('foreign'),org_id:'other-org',conversation_id:'a'},{...row('old-chat'),org_id:'org',conversation_id:'old'}],error:null});
  const hook=setup();await waitFor(()=>expect(hook.result.current.loading).toBe(false),{timeout:4000});
  expect(hook.result.current.messages).toEqual([]);hook.unmount();
 });
 it('uses the message ID as a tie breaker while paging equal timestamps',async()=>{
  mocks.respond.mockImplementation(async p=>({data:p.cursor?[row('0000')]:Array.from({length:51},(_,i)=>row(String(1000-i))),error:null}));
  const hook=setup();await waitFor(()=>expect(hook.result.current.hasMore).toBe(true));
  await act(async()=>{await hook.result.current.loadOlder();});
  expect(mocks.calls[1].cursor).toContain('id.lt.951');
  expect(mocks.calls[1].org_id).toBe('org');
  await waitFor(()=>expect(hook.result.current.messages).toHaveLength(51));hook.unmount();
 });
});
