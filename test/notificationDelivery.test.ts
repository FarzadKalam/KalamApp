import { describe, expect, it, vi } from 'vitest';
import {
  notificationActions,
  notificationThread,
  shouldAlert,
  supportsBackgroundReply,
} from '../supabase/functions/web-push/messagePolicy';
import {
  extractNotificationLinkTarget,
  parseAlertsCapabilityVersion,
  parseStructuredNotificationMessage,
  runWithConcurrency,
  shouldRefreshLastUsedAt,
  signNativeActionToken,
  verifyNativeActionToken,
} from '../supabase/functions/web-push/nativePayload';
import { requestCallAudio, setNativeIncomingCall } from '../utils/nativeAlertActions';

describe('notification delivery', () => {
  it('keeps authors and outgoing bot messages silent without hiding other participants', () => {
    const note = { section: 'notes', source_type: 'note', author_id: 'sender', conversation_key: 'group:x' };
    expect(shouldAlert(note, 'sender')).toBe(false);
    expect(shouldAlert(note, 'peer')).toBe(true);
    for (const section of ['bot_messages', 'bot_direct_messages', 'sms', 'instagram_messages', 'voip_calls']) {
      expect(shouldAlert({ section, payload: { direction: 'outbound' } }, 'peer')).toBe(false);
      expect(shouldAlert({ section, payload: { direction: 'inbound' } }, 'peer')).toBe(true);
    }
    expect(shouldAlert({ section: 'bot_messages', payload: { is_echo: true } }, 'peer')).toBe(false);
    expect(notificationActions(note)).toBe('reply,read,like');
    expect(notificationActions({ ...note, conversation_key: 'system' })).toBe('read');
    expect(notificationActions(note, { hasLink: true, alertsVersion: 2 })).toBe('reply,read,link');
    expect(notificationActions(note, { hasLink: true, alertsVersion: 1 })).toBe('reply,read,like');
    expect(notificationActions({ section: 'bot_messages', source_type: 'bot_message' }, { hasLink: true, alertsVersion: 2 })).toBe('reply,read,link');
    expect(notificationActions({ ...note, conversation_key: 'system' }, { hasLink: true, alertsVersion: 2 })).toBe('read,link');
    expect(notificationActions({ section: 'sms_messages', source_type: 'sms' }, { hasLink: true, alertsVersion: 2 })).toBe('link');
    expect(supportsBackgroundReply(note)).toBe(true);
    expect(supportsBackgroundReply({ section: 'bot_messages', source_type: 'bot_message' })).toBe(false);
  });

  it('groups across message IDs, isolates conversations, users and tenants', () => {
    const item = { section: 'notes', payload: { chat_group_id: 'group' }, source_id: '1' };
    const tag = notificationThread(item, 'org', 'viewer');
    expect(notificationThread({ ...item, source_id: '2' }, 'org', 'viewer')).toBe(tag);
    expect(notificationThread(item, 'other', 'viewer')).not.toBe(tag);
    expect(notificationThread(item, 'org', 'peer')).not.toBe(tag);
    expect(notificationThread({ ...item, payload: { chat_group_id: 'other' } }, 'org', 'viewer')).not.toBe(tag);
  });

  it('honors microphone refusal and clears the matching native ring', async () => {
    const ring = vi.fn().mockResolvedValue({});
    vi.stubGlobal('Capacitor', { Plugins: { TazeAlerts: { ring, microphone: async () => ({ granted: false }) } } });
    try {
      await expect(requestCallAudio()).rejects.toThrow('میکروفون');
      setNativeIncomingCall({ callId: 'a', remoteDisplayName: 'تماس', remoteNumber: '' });
      setNativeIncomingCall(null);
      expect(ring.mock.calls.map(([input]) => input.itemId)).toEqual(['a', '']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('signs and verifies HMAC-SHA256 native action tokens securely', async () => {
    const secret = 'test-secret-seed-123456';
    const token = await signNativeActionToken(
      { o: 'org-1', u: 'user-1', i: 'item-1', a: 'reply,read,like' },
      secret,
      3600,
    );
    const verified = await verifyNativeActionToken(token, secret);
    expect(verified).toMatchObject({ v: 1, o: 'org-1', u: 'user-1', i: 'item-1', a: 'reply,read,like' });

    // Wrong secret fails
    expect(await verifyNativeActionToken(token, 'other-secret')).toBeNull();
    // Tampered token fails
    const [body, sig] = token.split('.');
    const flipped = sig[0] === 'a' ? `b${sig.slice(1)}` : `a${sig.slice(1)}`;
    expect(await verifyNativeActionToken(`${body}.${flipped}`, secret)).toBeNull();
    // Expired token fails
    expect(await verifyNativeActionToken(token, secret, (verified?.e || 0) + 10)).toBeNull();
  });

  it('parses alerts capability version suffix accurately', () => {
    expect(parseAlertsCapabilityVersion('4.57.0+alerts2')).toBe(2);
    expect(parseAlertsCapabilityVersion('4.52.0+alerts1')).toBe(1);
    expect(parseAlertsCapabilityVersion('4.50.0')).toBe(0);
    expect(parseAlertsCapabilityVersion(null)).toBe(0);
  });

  it('parses structured note JSON and truncated attachment JSON without leaking raw JSON', () => {
    const imageNote = parseStructuredNotificationMessage(
      JSON.stringify({
        text: 'این عکس فاکتور را ببینید',
        attachments: [{ name: 'inv.jpg', url: 'https://cdn.example.com/inv.jpg', mimeType: 'image/jpeg' }],
      }),
    );
    expect(imageNote.displayBody).toBe('این عکس فاکتور را ببینید · 🖼 تصویر');
    expect(imageNote.primaryImage?.url).toBe('https://cdn.example.com/inv.jpg');

    const voiceNote = parseStructuredNotificationMessage(
      JSON.stringify({
        text: '',
        attachments: [{ name: 'v.ogg', url: 'https://cdn.example.com/v.ogg', fileType: 'voice' }],
      }),
    );
    expect(voiceNote.displayBody).toBe('🎤 پیام صوتی');

    const pdfNote = parseStructuredNotificationMessage(
      JSON.stringify({
        text: '',
        attachments: [{ name: 'contract.pdf', url: 'https://cdn.example.com/contract.pdf', mimeType: 'application/pdf' }],
      }),
    );
    expect(pdfNote.displayBody).toBe('📄 سند PDF');

    const truncated = parseStructuredNotificationMessage(
      '{"text":"گزارش ارسال شد","attachments":[{"name":"photo.png","url":"https://cdn.example.com/photo.p',
    );
    expect(truncated.displayBody).not.toContain('{"text"');
    expect(truncated.displayBody).toContain('گزارش ارسال شد');

    const plain = parseStructuredNotificationMessage('سلام، جلسه ساعت ۱۰ است.');
    expect(plain.displayBody).toBe('سلام، جلسه ساعت ۱۰ است.');
    expect(plain.attachments).toHaveLength(0);
  });

  it('extracts related records, internal links, and safe external URLs while rejecting unsafe schemes', () => {
    expect(extractNotificationLinkTarget({
      section: 'notes',
      moduleId: 'customers',
      recordId: 'cust-1234',
      primaryUrl: '/messages?tab=notes&conversation=direct:a:b',
      cleanText: 'لطفا بررسی کنید',
    })).toEqual({
      kind: 'record',
      route: '/customers/cust-1234',
      url: '',
      label: 'باز کردن رکورد',
      badge: 'مشتری',
    });

    // Skip duplicate link on task notification whose primaryUrl already opens the record
    expect(extractNotificationLinkTarget({
      section: 'tasks',
      moduleId: 'tasks',
      recordId: 'task-1234',
      primaryUrl: '/tasks/task-1234',
      cleanText: 'وظیفه جدید',
    })).toBeNull();

    expect(extractNotificationLinkTarget({
      section: 'notes',
      primaryUrl: '/messages?tab=notes',
      cleanText: 'ببینید: https://app.tazesystem.ir/invoices/inv-9988، ممنون',
    })).toEqual({
      kind: 'record',
      route: '/invoices/inv-9988',
      url: '',
      label: 'باز کردن لینک',
      badge: 'لینک داخلی',
    });

    expect(extractNotificationLinkTarget({
      section: 'notes',
      primaryUrl: '/messages?tab=notes',
      cleanText: 'لینک خارجی: https://example.com/docs/a.',
    })).toEqual({
      kind: 'url',
      route: '',
      url: 'https://example.com/docs/a',
      label: 'باز کردن لینک',
      badge: 'دارای لینک',
    });

    expect(extractNotificationLinkTarget({
      section: 'notes',
      primaryUrl: '/messages?tab=notes',
      cleanText: 'bad javascript:alert(1) data:text/html,hi',
    })).toBeNull();
  });

  it('bounds concurrency and throttles last_used_at updates', async () => {
    let active = 0;
    let maxActive = 0;
    const seen: number[] = [];
    await runWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      seen.push(item);
      active -= 1;
    });
    expect(maxActive).toBeLessThanOrEqual(3);
    expect(seen.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);

    const now = Date.parse('2026-12-30T00:00:00Z');
    expect(shouldRefreshLastUsedAt(null, 0, now)).toBe(true);
    expect(shouldRefreshLastUsedAt('2026-12-29T23:55:00Z', 1, now)).toBe(true);
    expect(shouldRefreshLastUsedAt('2026-12-29T23:00:00Z', 0, now)).toBe(false);
    expect(shouldRefreshLastUsedAt('2026-12-29T10:00:00Z', 0, now)).toBe(true);
  });
});
