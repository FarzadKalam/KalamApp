import {renderHook} from '@testing-library/react';
import {describe,it,expect} from 'vitest';
import {useInstagramUnreadMarkers} from './useInstagramUnreadMarkers';
const row=(id:string,sequence:number,direction:'inbound'|'outbound'='inbound')=>({id,inbound_sequence:sequence,direction,created_at:'2026-12-03T10:00:00Z',message_type:'text'});
describe('Instagram unread marks in an open conversation',()=>{
 it('retains opening marks after the shared read cursor clears and marks new inbound messages only',()=>{
  const messages=[row('old',1),row('new',2),row('sent',0,'outbound')];
  const hook=renderHook(({scope,rows,count})=>useInstagramUnreadMarkers(scope,rows,count),{initialProps:{scope:'org:viewer:a',rows:messages,count:1}});
  expect([...hook.result.current]).toEqual(['new']);
  hook.rerender({scope:'org:viewer:a',rows:[...messages,row('arriving',3)],count:0});
  expect([...hook.result.current]).toEqual(['new','arriving']);
  hook.rerender({scope:'org:viewer:b',rows:[row('other',1)],count:0});expect([...hook.result.current]).toEqual([]);
 });
 it('waits for the first page and never marks older pages as newly arrived',()=>{
  const hook=renderHook(({rows})=>useInstagramUnreadMarkers('org:viewer:a',rows,0),{initialProps:{rows:[] as ReturnType<typeof row>[]}});
  hook.rerender({rows:[row('latest',20)]});expect(hook.result.current.size).toBe(0);
  hook.rerender({rows:[row('earlier',10),row('latest',20)]});expect(hook.result.current.size).toBe(0);
 });
});
