import type { SupabaseClient } from '@supabase/supabase-js';
import { botPreviewPayload, extractNotificationLinkTarget, firstDisplayName, inboxChannel, inboxPresentation, parseStructuredNotificationMessage } from '../supabase/functions/web-push/nativePayload';
import { notificationActions } from '../supabase/functions/web-push/messagePolicy';

type Row = Record<string, any>;

// Only fetch media from the configured storage origin. Never fetch arbitrary message URLs.
function previewUrl(value: unknown) {
  if (!value || !import.meta.env.VITE_SUPABASE_URL) return '';
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' && url.origin === new URL(import.meta.env.VITE_SUPABASE_URL).origin
      && /^\/storage\/v1\/object\/(public|sign)\//.test(url.pathname) ? url.href : '';
  } catch { return ''; }
}

export function buildInboxDetails(item: Row, route: string, source: Row, names: Parameters<typeof inboxPresentation>[1]) {
  const payload: Row = botPreviewPayload(item.payload || {}, source);
  const parsed = parseStructuredNotificationMessage(String(item.body || ''), source.content || source.content_text, payload, source.metadata);
  const link = extractNotificationLinkTarget({
    section: item.section, moduleId: item.module_id || source.module_id, recordId: item.record_id || source.record_id,
    primaryUrl: route, cleanText: parsed.cleanText, attachments: parsed.attachments, payload,
  });
  const mediaUrl = previewUrl(parsed.primaryImage?.url);
  return {
    ...inboxPresentation({ ...item, payload }, names), body: parsed.displayBody,
    actions: notificationActions(item, { hasLink: Boolean(link), alertsVersion: 2 }),
    linkKind: link?.kind || '', linkLabel: link?.label || '', linkBadge: link?.badge || '',
    linkRoute: link?.route || '', linkUrl: link?.url || '',
    mediaUrl, mediaType: mediaUrl ? 'image' : parsed.primaryAttachment?.fileType || '',
    avatarUrl: [payload.conversation_avatar_url, payload.group_avatar_url, payload.author_avatar_url,
      payload.sender_avatar_url, payload.avatar_url].map(previewUrl).find(Boolean) || '',
  };
}

export async function loadInboxDetails(client: SupabaseClient, item: Row, route: string, note?: Row) {
  const p = item.payload || {};
  const org = item.org_id;
  const one = async (table: string, columns: string, id?: string): Promise<Row> => {
    if (!id) return {};
    const { data } = await client.from(table).select(columns).eq('org_id', org).eq('id', id).maybeSingle();
    return (data as unknown as Row) || {};
  };
  const { externalMessengerGroup } = inboxChannel(item);
  const direct = item.source_type === 'counterparty_bot_direct_message';
  const bot = direct || item.source_type === 'counterparty_bot_message';
  const [group, thread, source, company, organization, author] = await Promise.all([
    p.bot_group_id ? one('counterparty_bot_groups', 'group_title,metadata', p.bot_group_id) : one('chat_groups', 'name', p.chat_group_id),
    one('counterparty_bot_direct_threads', 'display_name,metadata,customer_id,supplier_id,employee_id', p.direct_thread_id),
    bot ? one(direct ? 'counterparty_bot_direct_messages' : 'counterparty_bot_messages', 'content_text,payload,file_url,file_name,mime_type', item.source_id) : note || {},
    externalMessengerGroup ? client.from('company_settings').select('trade_name,company_full_name,company_name').eq('org_id',org).limit(1).maybeSingle() : null,
    externalMessengerGroup ? client.from('organizations').select('name').eq('id',org).maybeSingle() : null,
    one('profiles', 'avatar_url', note?.author_id),
  ]);
  const contact = thread.customer_id ? await one('customers','full_name,image_url',thread.customer_id)
    : thread.supplier_id ? await one('suppliers','full_name,image_url',thread.supplier_id)
    : await one('employees','full_name,image_url',thread.employee_id);
  const details = buildInboxDetails(item, route, source, {
    title: item.category === 'internal' ? firstDisplayName(note?.author_name, item.title) : item.title,
    missed: item.section === 'voip_calls' && item.category === 'missed',
    sender: note?.author_name, groupTitle: firstDisplayName(group.name,group.group_title),
    thread: thread.display_name, contact: contact.full_name,
    organization: firstDisplayName(company?.data?.trade_name, company?.data?.company_full_name,
      company?.data?.company_name, organization?.data?.name),
  });
  details.avatarUrl ||= [group.metadata?.avatar_url, thread.metadata?.avatar_url, contact.image_url,
    author.avatar_url].map(previewUrl).find(Boolean) || '';
  return details;
}
