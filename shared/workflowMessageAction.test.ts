import { describe, expect, it } from 'vitest';
import {
  buildDefaultWorkflowMessageConfig,
  buildUnifiedWorkflowMessageConfig,
  getWorkflowMessageChannels,
  getWorkflowMessageTextField,
  WORKFLOW_MESSAGE_CHANNEL_LABELS,
  WORKFLOW_MESSAGE_CHANNELS,
} from './workflowMessageAction';
import { normalizeWhatsAppChatId } from '../supabase/functions/_shared/whatsapp-target';

describe('workflow system message device notification', () => {
  it('is opt-in by default', () => {
    expect(buildDefaultWorkflowMessageConfig().notify_when_app_closed).toBe(false);
  });

  it('preserves the device notification switch while normalizing a legacy note action', () => {
    const config = buildUnifiedWorkflowMessageConfig({
      type: 'send_note',
      config: { note_text: 'یادآوری', notify_when_app_closed: true },
    }, ['note']);
    expect(config.message_note).toBe('یادآوری');
    expect(config.notify_when_app_closed).toBe(true);
  });

  it('exposes whatsapp as the 8th messaging channel right after instagram', () => {
    expect(WORKFLOW_MESSAGE_CHANNELS).toHaveLength(8);
    expect(WORKFLOW_MESSAGE_CHANNELS.indexOf('whatsapp')).toBe(WORKFLOW_MESSAGE_CHANNELS.indexOf('instagram') + 1);
    expect(WORKFLOW_MESSAGE_CHANNEL_LABELS.whatsapp).toBe('واتساپ');
    const action = { type: 'send_message', config: { message_channels: ['whatsapp'], message_whatsapp: 'سلام' } };
    expect(getWorkflowMessageChannels(action)).toEqual(['whatsapp']);
    expect(getWorkflowMessageTextField(action, 'whatsapp')).toBe('message_whatsapp');
    expect(buildDefaultWorkflowMessageConfig().message_whatsapp).toBe('');
  });
});

describe('whatsapp target normalization', () => {
  it('normalizes Iranian mobiles, international numbers, and JIDs while rejecting invalid strings', () => {
    expect(normalizeWhatsAppChatId('09121234567')).toBe('989121234567@c.us');
    expect(normalizeWhatsAppChatId('۰۹۱۲۱۲۳۴۵۶۷')).toBe('989121234567@c.us');
    expect(normalizeWhatsAppChatId('+989121234567')).toBe('989121234567@c.us');
    expect(normalizeWhatsAppChatId('+44 7911 123456')).toBe('447911123456@c.us');
    expect(normalizeWhatsAppChatId('989121234567@s.whatsapp.net')).toBe('989121234567@c.us');
    expect(normalizeWhatsAppChatId('1234567890123@lid')).toBe('1234567890123@lid');
    expect(normalizeWhatsAppChatId('02188888888')).toBe('');
    expect(normalizeWhatsAppChatId('user@example.com')).toBe('');
    expect(normalizeWhatsAppChatId('10000000-0000-4000-8000-000000000001')).toBe('');
  });
});
