import { describe, expect, it, vi } from 'vitest';
import { isBotDirectInboxBlocked } from '../supabase/functions/_shared/bot-direct-inbox';

describe('bot inbox block lookup', () => {
  it.each(['telegram', 'bale', 'rubika'])('checks the exact organization, %s channel and contact', async channel => {
    const request = vi.fn<typeof fetch>(async () => Response.json([{ id: 'blocked-row' }]));
    await expect(isBotDirectInboxBlocked('https://internal.example', 'test-key', 'org-a', channel, 'contact-a', request)).resolves.toBe(true);
    const [target, options] = request.mock.calls[0];
    const url = new URL(String(target));
    expect(url.searchParams.get('org_id')).toBe('eq.org-a');
    expect(url.searchParams.get('channel_type')).toBe(`eq.${channel}`);
    expect(url.searchParams.get('chat_id')).toBe('eq.contact-a');
    expect(url.searchParams.get('inbox_blocked_at')).toBe('not.is.null');
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  });

  it('fails closed when the block state cannot be checked', async () => {
    const request = vi.fn<typeof fetch>(async () => new Response(null, { status: 503 }));
    await expect(isBotDirectInboxBlocked('https://internal.example', 'test-key', 'org-a', 'telegram', 'contact-a', request)).rejects.toThrow();
  });
});
