export type InternalChatGroupEventType =
  | 'group_created'
  | 'member_added'
  | 'member_removed'
  | 'member_left'
  | 'group_renamed';

export type InternalChatGroupEventPayload = {
  type: InternalChatGroupEventType;
  actor_id?: string | null;
  actor_name?: string | null;
  group_name?: string | null;
  target_user_ids?: string[];
  target_user_names?: string[];
  target_role_names?: string[];
};

const VALID_EVENT_TYPES = new Set<InternalChatGroupEventType>([
  'group_created',
  'member_added',
  'member_removed',
  'member_left',
  'group_renamed',
]);

export const extractInternalGroupEvent = (metadata: any): InternalChatGroupEventPayload | null => {
  if (!metadata || typeof metadata !== 'object') return null;
  const raw = metadata.chat_group_event;
  if (!raw || typeof raw !== 'object') return null;
  const type = String(raw.type || '').trim() as InternalChatGroupEventType;
  if (!VALID_EVENT_TYPES.has(type)) return null;
  return {
    type,
    actor_id: raw.actor_id ? String(raw.actor_id).trim() : null,
    actor_name: raw.actor_name ? String(raw.actor_name).trim() : null,
    group_name: raw.group_name ? String(raw.group_name).trim() : null,
    target_user_ids: Array.isArray(raw.target_user_ids)
      ? raw.target_user_ids.map((id: any) => String(id || '').trim()).filter(Boolean)
      : [],
    target_user_names: Array.isArray(raw.target_user_names)
      ? raw.target_user_names.map((name: any) => String(name || '').trim()).filter(Boolean)
      : [],
    target_role_names: Array.isArray(raw.target_role_names)
      ? raw.target_role_names.map((name: any) => String(name || '').trim()).filter(Boolean)
      : [],
  };
};

const formatActorLabel = (event: InternalChatGroupEventPayload, currentUserId?: string | null) => {
  const actorId = String(event.actor_id || '').trim();
  const me = String(currentUserId || '').trim();
  if (me && actorId && actorId === me) return 'شما';
  return String(event.actor_name || '').trim() || 'همکار';
};

const formatTargetList = (
  event: InternalChatGroupEventPayload,
  currentUserId?: string | null,
): { text: string; includesMe: boolean; onlyMe: boolean } => {
  const me = String(currentUserId || '').trim();
  const userIds = event.target_user_ids || [];
  const userNames = event.target_user_names || [];
  const roleNames = event.target_role_names || [];
  const parts: string[] = [];
  let includesMe = false;

  userIds.forEach((id, idx) => {
    if (me && id === me) {
      includesMe = true;
    } else {
      const name = userNames[idx];
      if (name) parts.push(name);
    }
  });

  // Fallback when only names are stored (no ids)
  if (!userIds.length && userNames.length) {
    parts.push(...userNames);
  }

  roleNames.forEach((roleName) => {
    if (roleName) parts.push(`نقش «${roleName}»`);
  });

  const onlyMe = includesMe && parts.length === 0;
  if (includesMe) parts.unshift('شما');
  return {
    text: parts.join('، '),
    includesMe,
    onlyMe,
  };
};

export const formatInternalGroupEventText = (
  event: InternalChatGroupEventPayload,
  currentUserId?: string | null,
): string => {
  const actor = formatActorLabel(event, currentUserId);
  const groupName = String(event.group_name || '').trim() || 'گروه داخلی';

  switch (event.type) {
    case 'group_created': {
      const actorId = String(event.actor_id || '').trim();
      const me = String(currentUserId || '').trim();
      if (me && actorId && actorId === me) {
        return `شما گروه «${groupName}» را ایجاد کردید.`;
      }
      return `${actor} گروه «${groupName}» را ایجاد کرد.`;
    }
    case 'member_added': {
      const targets = formatTargetList(event, currentUserId);
      const actorIsMe = Boolean(currentUserId && event.actor_id && event.actor_id === currentUserId);
      if (!targets.text) {
        return actorIsMe
          ? `شما اعضای جدیدی به گروه «${groupName}» اضافه کردید.`
          : `${actor} اعضای جدیدی به گروه «${groupName}» اضافه کرد.`;
      }
      if (targets.onlyMe && !actorIsMe) {
        return `${actor} شما را به گروه «${groupName}» اضافه کرد.`;
      }
      return actorIsMe
        ? `شما ${targets.text} را به گروه اضافه کردید.`
        : `${actor}، ${targets.text} را به گروه اضافه کرد.`;
    }
    case 'member_removed': {
      const targets = formatTargetList(event, currentUserId);
      const actorIsMe = Boolean(currentUserId && event.actor_id && event.actor_id === currentUserId);
      if (!targets.text) {
        return actorIsMe
          ? `شما عضوی را از گروه حذف کردید.`
          : `${actor} عضوی را از گروه حذف کرد.`;
      }
      if (targets.onlyMe && !actorIsMe) {
        return `${actor} شما را از گروه «${groupName}» حذف کرد.`;
      }
      return actorIsMe
        ? `شما ${targets.text} را از گروه حذف کردید.`
        : `${actor}، ${targets.text} را از گروه حذف کرد.`;
    }
    case 'member_left': {
      const actorIsMe = Boolean(currentUserId && event.actor_id && event.actor_id === currentUserId);
      return actorIsMe ? 'شما گروه را ترک کردید.' : `${actor} گروه را ترک کرد.`;
    }
    case 'group_renamed': {
      const actorIsMe = Boolean(currentUserId && event.actor_id && event.actor_id === currentUserId);
      return actorIsMe
        ? `شما نام گروه را به «${groupName}» تغییر دادید.`
        : `${actor} نام گروه را به «${groupName}» تغییر داد.`;
    }
  }
};

export const buildInternalGroupEventNote = (params: {
  orgId: string;
  groupId: string;
  groupName: string;
  actorId: string;
  actorName: string;
  mentionUserIds?: string[];
  mentionRoleIds?: string[];
  event: InternalChatGroupEventPayload;
}) => {
  const normalizedEvent: InternalChatGroupEventPayload = {
    ...params.event,
    actor_id: params.event.actor_id || params.actorId,
    actor_name: params.event.actor_name || params.actorName,
    group_name: params.event.group_name || params.groupName,
  };
  const content = formatInternalGroupEventText(normalizedEvent, null);
  return {
    org_id: params.orgId,
    module_id: 'chat_groups',
    record_id: params.groupId,
    content,
    source_type: 'system',
    author_id: params.actorId,
    author_name: params.actorName,
    mention_user_ids: Array.from(new Set((params.mentionUserIds || []).filter(Boolean))),
    mention_role_ids: Array.from(new Set((params.mentionRoleIds || []).filter(Boolean))),
    metadata: {
      source_type: 'internal_message',
      chat_group_id: params.groupId,
      conversation_key: `group:${params.groupId}`,
      chat_group_event: normalizedEvent,
    },
  };
};
