// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { ingestTelegramPollingBatch } from '../supabase/functions/_shared/telegram-inbound';
describe('Telegram polling ingestion', () => {
 const options = () => ({ updates: [{ update_id: 1 }, { update_id: 2 }], supabaseUrl: 'https://internal.test', secret: 'private-secret', serviceRoleKey: 'server-key', fetch: vi.fn(async () => Response.json({ success: true })) as any });
 it('sends every update in order to the existing handler', async () => {
  const o=options(); await ingestTelegramPollingBatch(o);
  expect(o.fetch).toHaveBeenCalledTimes(2);
  expect(JSON.parse(o.fetch.mock.calls[0][1].body)).toEqual(o.updates[0]);
  expect(JSON.parse(o.fetch.mock.calls[1][1].body)).toEqual(o.updates[1]);
  expect(o.fetch.mock.calls[0][0]).toBe('https://internal.test/functions/v1/bot-webhook/telegram/private-secret');
 });
 it('stops on a storage failure rather than accepting the rest of a batch', async () => {
  const o=options();o.fetch.mockResolvedValueOnce(Response.json({success:false}));
  await expect(ingestTelegramPollingBatch(o)).rejects.toThrow('ثبت پیام');expect(o.fetch).toHaveBeenCalledTimes(1);
 });
 it('does not accept an HTTP error reporting success', async () => {
  const o=options();o.fetch.mockResolvedValueOnce(Response.json({success:true},{status:503}));
  await expect(ingestTelegramPollingBatch(o)).rejects.toThrow('ثبت پیام');
 });
 it('rejects missing receive credentials before any request and skips an empty batch', async () => {
  const o=options();o.secret='';await expect(ingestTelegramPollingBatch(o)).rejects.toThrow();expect(o.fetch).not.toHaveBeenCalled();
  o.updates=[];await ingestTelegramPollingBatch(o);expect(o.fetch).not.toHaveBeenCalled();
 });
});
