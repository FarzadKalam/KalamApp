import { describe, expect, it } from 'vitest';
import {
  buildInternalGroupEventNote,
  extractInternalGroupEvent,
  formatInternalGroupEventText,
} from './internalChatGroupEvents';

describe('internalChatGroupEvents', () => {
  it('formats personalized Persian lifecycle messages for creator, added user, and others', () => {
    const created = {
      type: 'group_created' as const,
      actor_id: 'u1',
      actor_name: 'مجتبی جعفری',
      group_name: 'اسناد مالی',
    };
    expect(formatInternalGroupEventText(created, 'u1')).toBe('شما گروه «اسناد مالی» را ایجاد کردید.');
    expect(formatInternalGroupEventText(created, 'u2')).toBe('مجتبی جعفری گروه «اسناد مالی» را ایجاد کرد.');

    const added = {
      type: 'member_added' as const,
      actor_id: 'u1',
      actor_name: 'مجتبی جعفری',
      group_name: 'اسناد مالی',
      target_user_ids: ['u2'],
      target_user_names: ['امیر خواهانی'],
    };
    expect(formatInternalGroupEventText(added, 'u2')).toBe('مجتبی جعفری شما را به گروه «اسناد مالی» اضافه کرد.');
    expect(formatInternalGroupEventText(added, 'u1')).toBe('شما امیر خواهانی را به گروه اضافه کردید.');
    expect(formatInternalGroupEventText(added, 'u3')).toBe('مجتبی جعفری، امیر خواهانی را به گروه اضافه کرد.');

    const left = {
      type: 'member_left' as const,
      actor_id: 'u2',
      actor_name: 'امیر خواهانی',
      group_name: 'اسناد مالی',
    };
    expect(formatInternalGroupEventText(left, 'u2')).toBe('شما گروه را ترک کردید.');
    expect(formatInternalGroupEventText(left, 'u1')).toBe('امیر خواهانی گروه را ترک کرد.');
  });

  it('builds valid system note payloads with chat_group_id and extracts event cleanly', () => {
    const note = buildInternalGroupEventNote({
      orgId: 'org-1',
      groupId: 'grp-1',
      groupName: 'تیم فروش',
      actorId: 'u1',
      actorName: 'مجتبی جعفری',
      mentionUserIds: ['u1', 'u2'],
      event: {
        type: 'group_renamed',
        group_name: 'تیم فروش ویژه',
      },
    });
    expect(note.module_id).toBe('chat_groups');
    expect(note.record_id).toBe('grp-1');
    expect(note.source_type).toBe('system');
    expect(note.metadata.chat_group_id).toBe('grp-1');
    expect(note.metadata.conversation_key).toBe('group:grp-1');

    const extracted = extractInternalGroupEvent(note.metadata);
    expect(extracted?.type).toBe('group_renamed');
    expect(extracted?.group_name).toBe('تیم فروش ویژه');
    expect(extractInternalGroupEvent({ foo: 'bar' })).toBeNull();
  });
});
