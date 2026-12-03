import React from 'react';
import {App,ConfigProvider} from 'antd';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
const state=vi.hoisted(()=>({params:{} as Record<string,unknown>,calls:0,result:()=>Promise.resolve({data:[] as any[],error:null})}));
vi.mock('../../supabaseClient',()=>({supabase:{rpc:async()=>({data:[],error:null}),from:()=>{
 state.calls++;state.params={};const query:any={select:()=>query,eq:(key:string,value:unknown)=>{state.params[key]=value;return query;},order:()=>query,limit:(value:number)=>{state.params.limit=value;return query;},then:(resolve:any,reject:any)=>state.result().then(resolve,reject)};return query;
}}}));
vi.mock('../../utils/sessionCache',()=>({fetchSessionBootstrap:async()=>({orgId:'org',user:{id:'viewer'}})}));
vi.mock('../SmartFieldRenderer',()=>({default:()=>null,RelationQuickCreateHost:({open,initialValues,overlayZIndexBase,fullCreateOverlayZIndex}:any)=>open?<div role="dialog" aria-label="پیش‌نویس مخاطب" data-layer={fullCreateOverlayZIndex} data-base={overlayZIndexBase}>{JSON.stringify(initialValues)}</div>:null}));
import InstagramConversationLinkModal from './InstagramConversationLinkModal';
const show=(conversationId='chat')=>render(<ConfigProvider direction="rtl"><App><InstagramConversationLinkModal open conversationId={conversationId} contactName="مخاطب" username="@person" onClose={vi.fn()} onSaved={vi.fn()} /></App></ConfigProvider>);
beforeEach(()=>{state.calls=0;state.result=()=>Promise.resolve({data:[{org_id:'org',conversation_id:'chat',direction:'inbound',content_text:'موبایل من ۰۹۱۲۳۴۵۶۷۸۹'}],error:null});});
afterEach(cleanup);
describe('Instagram contact creation',()=>{
 it.each([['ثبت مشتری از این دایرکت','mobile_1'],['ثبت لید از این دایرکت','mobile']])('prepares %s from a bounded scoped query only after the user asks',async(label,phoneField)=>{
  show();await screen.findByRole('button',{name:label});expect(state.calls).toBe(0);
  fireEvent.click(screen.getByRole('button',{name:label}));
  const draft=await screen.findByRole('dialog',{name:'پیش‌نویس مخاطب'});
  expect(JSON.parse(draft.textContent||'{}')).toMatchObject({instagram_id:'person',[phoneField]:'+989123456789'});
  expect(state.params).toEqual({org_id:'org',conversation_id:'chat',direction:'inbound',limit:10});
  expect(Number(draft.dataset.layer)).toBeGreaterThan(Number(draft.dataset.base));
 });
 it('does not fill a new conversation with a late result from the previous one',async()=>{
  let finish!:(value:any)=>void;state.result=()=>new Promise(resolve=>{finish=resolve;});
  const view=show();fireEvent.click(await screen.findByRole('button',{name:'ثبت لید از این دایرکت'}));
  await waitFor(()=>expect(state.calls).toBe(1));
  view.rerender(<ConfigProvider direction="rtl"><App><InstagramConversationLinkModal open conversationId="other-chat" onClose={vi.fn()} onSaved={vi.fn()} /></App></ConfigProvider>);
  finish({data:[{org_id:'org',conversation_id:'chat',direction:'inbound',content_text:'09123456789'}],error:null});
  await waitFor(()=>expect(screen.queryByRole('dialog',{name:'پیش‌نویس مخاطب'})).not.toBeInTheDocument());
 });
});
