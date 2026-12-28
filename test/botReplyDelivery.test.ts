import { expect, it, vi } from 'vitest';
import { checkedDelivery, replyDestination } from '../supabase/functions/bot-webhook/delivery';

for (const provider of ['telegram', 'bale', 'rubika'] as const) {
  it(provider + ' routes private responses without disclosing to unverified chats', () => {
    expect(replyDestination(provider, 'private-id', 'staff', 'private')).toBe('private-id');
    expect(replyDestination(provider, 'unknown', 'staff')).toBe('staff');
  });
  it(provider + ' requires confirmation', async () => {
    const ack = provider === 'rubika' ? { status: 'OK' } : { ok: true };
    await expect(checkedDelivery(provider, async () => ack)).resolves.toEqual(ack);
    for (const invalid of [null, {}, { ok: false }, { status: 'OK', data: { status: 'INVALID' } }])
      await expect(checkedDelivery(provider, async () => invalid)).rejects.toThrow();
  });
  it(provider + ' never retries ambiguous transport failures', async () => {
    const send = vi.fn().mockRejectedValue(new Error('network'));
    await expect(checkedDelivery(provider, send)).rejects.toThrow('network');
    expect(send).toHaveBeenCalledTimes(1);
  });
}
it('retries explicit Rubika server errors within bounds', async () => {
  const send = vi.fn().mockResolvedValue({ status: 'SERVER_ERROR' });
  await expect(checkedDelivery('rubika', send)).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(3);
});
