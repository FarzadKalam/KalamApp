import { describe, expect, it } from 'vitest';
import { buildInboxDetails } from './nativeInboxPresentation';
import { inboxPresentation } from '../supabase/functions/web-push/nativePayload';
import { createInboxReadState, cursorCovers } from './inboxReadState';
import { matchesOpenInbox } from './communicationRealtimeBus';
import { pendingInboxItems } from './nativeInboxRecovery';

describe('Android inbox and FCM parity', () => {
  it.each([['rubika','روبیکا'], ['bale','بله'], ['telegram','تلگرام']])('resolves %s group identity and link', (channel, label) => {
    const row = { section: 'bot_messages', title: channel, category: channel,
      payload: { bot_group_id: 'group', sender_display_name: 'سارا' } };
    const names = { groupTitle: 'فروش', organization: 'تازه' };
    const data = buildInboxDetails(row, '/messages', {content_text: 'خبر https://example.org/news،'}, names);
    expect(data).toMatchObject(inboxPresentation(row, names));
    expect(data).toMatchObject({title: 'فروش', group: '1', sender: 'سارا', label: 'گروه ' + label + ' - تازه',
      actions: 'reply,read,link', linkLabel: 'باز کردن لینک', linkUrl: 'https://example.org/news' });
    expect(inboxPresentation(row).title).toBe('گروه ' + label);
    expect(inboxPresentation({...row,category:'bot'}).title).toBe('گروه ' + label);
  });
  it('keeps a group URL accessible when the sender is also linked to a customer', () => {
    const data = buildInboxDetails({section:'bot_messages', category:'rubika', module_id:'customers',
      record_id:'customer-1', payload:{bot_group_id:'group'}}, '/messages',
      {content_text:'الف'.repeat(100) + ' https://example.org/test', payload:{sender_name:'نیما'}}, {groupTitle:'پشتیبانی'});
    expect(data).toMatchObject({sender:'نیما', linkUrl:'https://example.org/test', linkLabel:'باز کردن لینک'});
  });
  it('prefers the record over a URL and keeps the link out of the chat tap target', () => {
    const data = buildInboxDetails({section:'notes', source_type:'note', conversation_key:'direct:a:b'},
      '/messages', {content:'نشانی https://example.org', module_id:'customers', record_id:'customer-1'}, {});
    expect(data).toMatchObject({linkRoute:'/customers/customer-1', linkLabel:'باز کردن رکورد', actions:'reply,read,link'});
  });
  it('does not turn an untrusted image origin into a native preview', () => {
    expect(buildInboxDetails({payload:{image_url:'https://example.org/image.jpg'}}, '/messages', {}, {}).mediaUrl).toBe('');
  });
});

describe('read synchronization and live conversation routing', () => {
  const now = Date.now();
  const event = { id:'e', section:'notes', source_type:'note', source_id:'b', conversation_key:'group:a', created_at:new Date(now).toISOString() };
  const cursor = { channel:'internal', conversation_key:'group:a', read_through_at:event.created_at, read_through_id:'b' };
  it('keeps later events and unrelated threads, including at equal timestamps', () => {
    expect(cursorCovers(event,cursor)).toBe(true);
    expect(cursorCovers({...event,source_id:'c'},cursor)).toBe(false);
    expect(cursorCovers({...event,conversation_key:'group:b'},cursor)).toBe(false);
    expect(pendingInboxItems([event],[],now,[cursor])).toEqual([]);
  });
  it('filters delayed responses after a read only for the same viewer and source', () => {
    const state = createInboxReadState();
    state.entry({...event,read_at:event.created_at});
    expect(state.has(event)).toBe(true);
    expect(state.has({...event,source_type:'note_like'})).toBe(false);
    expect(createInboxReadState().has(event)).toBe(false);
    state.entry({...event,read_at:null});
    expect(state.has(event)).toBe(false);
    state.cursor(cursor);
    expect(state.has(event)).toBe(true);
  });
  it('matches only the targeted thread', () => {
    expect(matchesOpenInbox(event,'live:internal:group:a')).toBe(true);
    expect(matchesOpenInbox(event,'live:internal:group:b')).toBe(false);
    expect(matchesOpenInbox({source_type:'counterparty_bot_message',payload:{bot_group_id:'x'}},'bot:x')).toBe(true);
    expect(matchesOpenInbox({source_type:'counterparty_bot_direct_message',payload:{direct_thread_id:'x'}},'live:bot_direct:x')).toBe(true);
  });
});
