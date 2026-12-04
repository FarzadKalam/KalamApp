// @vitest-environment node
import {describe,it,expect,vi} from 'vitest';
import {receiveTelegramTick} from '../supabase/functions/_shared/telegram-receive-tick';
describe('Scheduled Telegram receive',()=>{
 it('uses a bounded integration list and delegates to the existing bot handler',async()=>{
  const read=vi.fn().mockResolvedValueOnce(new Response(null,{headers:{'content-range':'*/2'}})).mockResolvedValueOnce(Response.json([{id:'connection-a',org_id:'org-a'},{id:'connection-b',org_id:'org-b'}]))
   .mockResolvedValueOnce(Response.json({success:true,received:2})).mockResolvedValueOnce(Response.json({success:false},{status:503}));
  expect(await receiveTelegramTick('https://internal.test','server-key',read)).toEqual({checked:2,failed:1,received:2});
  expect(read.mock.calls[1][0]).toContain('limit=5');
  expect(JSON.parse(read.mock.calls[2][1].body)).toEqual({action:'receive_telegram_updates',channel:'telegram',connectionId:'connection-a'});
  expect(JSON.parse(read.mock.calls[3][1].body).connectionId).toBe('connection-b');
 });
 it('does not report an unreadable integration list as successful processing',async()=>{
  const read=vi.fn().mockResolvedValueOnce(Response.json({},{status:503}));
  await expect(receiveTelegramTick('https://internal.test','server-key',read)).rejects.toThrow();
  expect(read).toHaveBeenCalledTimes(1);
 });
 it('rotates beyond the first page without using per-organization success as a cursor',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(60_000);
  try {
   const read=vi.fn().mockResolvedValueOnce(new Response(null,{headers:{'content-range':'*/6'}})).mockResolvedValueOnce(Response.json([]));
   expect(await receiveTelegramTick('https://internal.test','server-key',read)).toEqual({checked:0,failed:0,received:0});
   expect(read.mock.calls[1][0]).toContain('offset=5');
  } finally {clock.mockRestore();}
 });
});
