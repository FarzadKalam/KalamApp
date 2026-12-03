// @vitest-environment node
import {describe,it,expect,vi} from 'vitest';
import {instagramHistory,normalizeInstagramHistoryMessages} from '../supabase/functions/instagram-boxapi/history';
const account={id:'page',instagram_user_id:'own',provider_account_id:'remote',username:'page'};
const conversation={id:'thread',org_id:'org',provider_thread_id:'contact'};
describe('Native Instagram history',()=>{
 it('distinguishes native sends and receives and rejects a message for another contact',()=>{
  const entry=(id:string,from:string,to:string)=>({id,from:{id:from},to:{data:[{id:to}]},message:'Text',created_time:'2026-12-01T10:00:00Z'});
  const rows=normalizeInstagramHistoryMessages({messages:{data:[entry('out','own','contact'),entry('in','contact','own'),entry('foreign','stranger','own')]}},account,conversation);
  expect(rows.map(row=>[row.provider_message_id,row.direction,row.source_app])).toEqual([['out','outbound','instagram'],['in','inbound',null]]);
  expect(rows.every(row=>row.metadata.historical)).toBe(true);
 });
 it('requests provider history without routing it through the outbound send queue',async()=>{
  const send=vi.fn();const history=instagramHistory({read:vi.fn(),rpc:vi.fn(),send});
  await history.request({},account,conversation);
  expect(send).toHaveBeenLastCalledWith({},'conversation_conversations',{account_id:'remote',user_id:'contact'});
  await history.request({},account,{...conversation,provider_conversation_id:'graph'});
  expect(send).toHaveBeenLastCalledWith({},'conversation_messages',{account_id:'remote',conversation_id:'graph'});
 });
 it('does not import unsolicited or expired callback history',async()=>{
  const rpc=vi.fn(),read=vi.fn().mockResolvedValue([{...conversation,history_requested_at:'2000-01-01'}]);
  await instagramHistory({read,rpc,send:vi.fn()}).callback({org_id:'org'},account,{event_type:'conversation_messages',data:{request:{conversation_id:'graph'},success:true,result:{messages:{data:[]}}}});
  expect(rpc).not.toHaveBeenCalled();
 });
});
