import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { normalizeWhatsAppMessage, verifyWebhook } from './message';

describe('WhatsApp message transport', () => {
  const timestamp = 1_750_000_000;
  const inbound = { id: 'msg-1', fromMe: false, from: '989121234567@s.whatsapp.net', body: 'سلام', timestamp };

  it('preserves the remote identity and timestamp without accepting groups or empty placeholders', () => {
    expect(normalizeWhatsAppMessage(inbound)).toMatchObject({
      chat: '989121234567@c.us', direction: 'inbound', content: 'سلام',
      at: new Date(timestamp * 1000).toISOString(),
    });
    expect(normalizeWhatsAppMessage({ ...inbound, from: '1234567890@g.us' })).toBeNull();
    expect(normalizeWhatsAppMessage({ ...inbound, body: '' })).toBeNull();
  });

  it('preserves only the internal object path and derives the outbound recipient from to', () => {
    expect(normalizeWhatsAppMessage({
      ...inbound, fromMe: true, to: '1234567890@lid', hasMedia: true,
      media: { mimetype: 'image/jpeg', url: 'http://private-waha/api/files/photo.jpg?secret=internal' },
    })).toMatchObject({ chat: '1234567890@lid', direction: 'outbound', kind: 'image', mediaPath: '/api/files/photo.jpg' });
  });

  it('validates the exact webhook body and the per-session secret', async () => {
    const body = new TextEncoder().encode(JSON.stringify(inbound));
    const signature = createHmac('sha512', 'session-secret').update(body).digest('hex');
    await expect(verifyWebhook(body, signature, 'session-secret')).resolves.toBe(true);
    await expect(verifyWebhook(body, signature, 'other-session')).resolves.toBe(false);
    await expect(verifyWebhook(body, 'invalid', 'session-secret')).resolves.toBe(false);
  });
});
