import React from 'react';
import { Button, Tooltip } from 'antd';
import IdentityAvatar, { ROLE_AVATAR_PALETTE } from '../common/IdentityAvatar';
import { normalizeRoleIconKey, ROLE_ICON_OPTIONS, type RoleIconKey } from '../../utils/roleIconCatalog';

export const groupAvatar = (row?: { avatar_icon?: string | null; avatar_color?: string | null }) => ({
  iconKey: normalizeRoleIconKey(row?.avatar_icon),
  avatarColor: ROLE_AVATAR_PALETTE.find(([, color]) => color === row?.avatar_color)?.[1] || ROLE_AVATAR_PALETTE[0][1],
});
export type GroupAvatar = { iconKey: RoleIconKey; avatarColor: string };

export default function GroupAvatarField({ value, onChange }: { value: GroupAvatar; onChange: (next: GroupAvatar) => void }) {
  return <div className="space-y-2">
    <div className="flex items-center gap-2">
      <IdentityAvatar size={40} option={{ kind: 'chat_group', id: '', label: 'تصویر گروه', ...value }} />
      <span className="text-xs font-semibold">تصویر گروه</span>
      <div className="ms-auto flex flex-wrap gap-1">
        {ROLE_AVATAR_PALETTE.map(([, color], index) => (
          <button key={color} type="button" style={{ backgroundColor: color }}
            className="h-7 w-7 rounded-full text-white" aria-label={`رنگ ${(index + 1).toLocaleString('fa-IR')}`}
            aria-pressed={color === value.avatarColor} onClick={() => onChange({ ...value, avatarColor: color })}>
            {color === value.avatarColor ? '✓' : null}
          </button>
        ))}
      </div>
    </div>
    <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto rounded-xl bg-slate-50 p-1 dark:bg-white/5">
      {ROLE_ICON_OPTIONS.map(({ key, label, icon }) => (
        <Tooltip title={label} key={key}>
          <Button aria-label={label} aria-pressed={value.iconKey === key}
            type={value.iconKey === key ? 'primary' : 'text'} icon={icon}
            onClick={() => onChange({ ...value, iconKey: key })} />
        </Tooltip>
      ))}
    </div>
  </div>;
}
