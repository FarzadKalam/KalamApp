import React from 'react';
import {act,renderHook,waitFor} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({invoke:vi.fn(),bootstrap:vi.fn(),listeners:new Set<(event:string,session:any)=>void>()}));
vi.mock('../supabaseClient',()=>({supabase:{
 auth:{onAuthStateChange:(callback:any)=>{mocks.listeners.add(callback);return {data:{subscription:{unsubscribe:()=>mocks.listeners.delete(callback)}}};}},
 from:()=>({select:()=>({eq:()=>({in:async()=>({data:[],error:null})})})}),
 functions:{invoke:(...args:any[])=>mocks.invoke(...args)},
}}));
vi.mock('../utils/sessionCache',()=>({fetchSessionBootstrap:()=>mocks.bootstrap()}));
import {useInstagramMediaCache} from './useInstagramMediaCache';
const setup=()=>{
 const client=new QueryClient({defaultOptions:{queries:{retry:false,cacheTime:0}}});
 const wrapper=({children}:{children:React.ReactNode})=><QueryClientProvider client={client}>{children}</QueryClientProvider>;
 return {client,wrapper};
};
beforeEach(()=>{
 mocks.invoke.mockReset().mockResolvedValue({data:{success:true},error:null});
 mocks.bootstrap.mockReset().mockResolvedValue({user:{id:'viewer'}});mocks.listeners.clear();
});
describe('Instagram media request integration',()=>{
 it('enqueues only the changed message when the contact and account batch is unchanged',async()=>{
  const {client,wrapper}=setup();
  const hook=renderHook(({ids})=>useInstagramMediaCache('org',ids),{wrapper,initialProps:{ids:['account','avatar','message-a']}});
  await waitFor(()=>expect(mocks.invoke).toHaveBeenCalledTimes(1));
  hook.rerender({ids:['account','avatar','message-b']});
  await waitFor(()=>expect(mocks.invoke).toHaveBeenCalledTimes(2));
  expect(mocks.invoke.mock.calls[1][1].body.recordIds).toEqual(['message-b']);
  expect(mocks.invoke.mock.calls[1][1].headers['x-client-info']).toBe('kalamapp; org=org');
  hook.unmount();client.clear();
 });
 it('does not carry a viewer into a different organization and resets reservations for a new viewer',async()=>{
  const {client,wrapper}=setup();
  const hook=renderHook(({org})=>useInstagramMediaCache(org,['avatar']),{wrapper,initialProps:{org:'one'}});
  await waitFor(()=>expect(mocks.invoke).toHaveBeenCalledTimes(1));
  let resolve!:(snapshot:any)=>void;mocks.bootstrap.mockImplementationOnce(()=>new Promise(yes=>{resolve=yes;}));
  hook.rerender({org:'two'});await act(async()=>{await Promise.resolve();});
  expect(mocks.invoke).toHaveBeenCalledTimes(1);
  await act(async()=>{resolve({user:{id:'viewer'}});});
  await waitFor(()=>expect(mocks.invoke).toHaveBeenCalledTimes(2));
  await act(async()=>{for(const callback of mocks.listeners)callback('SIGNED_IN',{user:{id:'other-viewer'}});});
  await waitFor(()=>expect(mocks.invoke).toHaveBeenCalledTimes(3));
  hook.unmount();client.clear();
 });
 it('shares per-record reservations across simultaneous media consumers',async()=>{
  const {client,wrapper}=setup();
  const hook=renderHook(()=>{useInstagramMediaCache('org',['common','first']);useInstagramMediaCache('org',['common','second']);},{wrapper});
  await waitFor(()=>expect(mocks.invoke).toHaveBeenCalledTimes(2));
  const ids=mocks.invoke.mock.calls.flatMap(call=>call[1].body.recordIds);
  expect(ids.filter(id=>id==='common')).toHaveLength(1);expect(new Set(ids)).toEqual(new Set(['common','first','second']));
  hook.unmount();client.clear();
 });
});
