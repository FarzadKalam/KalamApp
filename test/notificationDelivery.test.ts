import {describe,expect,it,vi} from 'vitest';
import {notificationThread,shouldAlert,notificationActions} from '../supabase/functions/web-push/messagePolicy';
import {requestCallAudio,setNativeIncomingCall} from '../utils/nativeAlertActions';

describe('notification delivery',()=>{
  it('keeps authors and outgoing bot messages silent without hiding other participants',()=>{
    const note={section:'notes',source_type:'note',author_id:'sender',conversation_key:'group:x'};
    expect(shouldAlert(note,'sender')).toBe(false);
    expect(shouldAlert(note,'peer')).toBe(true);
    for(const section of ['bot_messages','bot_direct_messages','sms','instagram_messages','voip_calls']) {
      expect(shouldAlert({section,payload:{direction:'outbound'}},'peer')).toBe(false);
      expect(shouldAlert({section,payload:{direction:'inbound'}},'peer')).toBe(true);
    }
    expect(shouldAlert({section:'bot_messages',payload:{is_echo:true}},'peer')).toBe(false);
    expect(notificationActions(note)).toBe('reply,read,like');
    expect(notificationActions({...note,conversation_key:'system'})).toBe('read');
  });
  it('groups across message IDs, isolates conversations, users and tenants',()=>{
    const item={section:'notes',payload:{chat_group_id:'group'},source_id:'1'};
    const tag=notificationThread(item,'org','viewer');
    expect(notificationThread({...item,source_id:'2'},'org','viewer')).toBe(tag);
    expect(notificationThread(item,'other','viewer')).not.toBe(tag);
    expect(notificationThread(item,'org','peer')).not.toBe(tag);
    expect(notificationThread({...item,payload:{chat_group_id:'other'}},'org','viewer')).not.toBe(tag);
  });
  it('honors microphone refusal and clears the matching native ring',async()=>{
    const ring=vi.fn().mockResolvedValue({});
    vi.stubGlobal('Capacitor',{Plugins:{TazeAlerts:{ring,microphone:async()=>({granted:false})}}});
    try {
      await expect(requestCallAudio()).rejects.toThrow('میکروفون');
      setNativeIncomingCall({callId:'a',remoteDisplayName:'تماس',remoteNumber:''});
      setNativeIncomingCall(null);
      expect(ring.mock.calls.map(([input])=>input.itemId)).toEqual(['a','']);
    } finally {vi.unstubAllGlobals();}
  });
});
