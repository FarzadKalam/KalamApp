import { useRef } from 'react';
import { Avatar } from 'antd';
import { AppstoreOutlined, InstagramOutlined } from '@ant-design/icons';

type Account = { id: string; username: string; display_name?: string | null; profile_photo_url?: string | null };

/** Shared, keyboard-accessible account tabs for both inbox surfaces. */
export default function InstagramAccountsRail({ accounts, value, onChange, total }: {
  accounts: Account[]; value: string; onChange: (id: string) => void; total?: number;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const options = [{ id: 'all', username: 'همهٔ پیج‌ها', display_name: '', profile_photo_url: '' }, ...accounts];
  const select = (id: string, index: number, focus = false) => {
    onChange(id);
    const button = rail.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index];
    if (focus) button?.focus();
    button?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
  };
  return <div className="instagram-account-rail" role="tablist" aria-label="انتخاب پیج اینستاگرام" ref={rail} dir="rtl">
    {options.map((account, index) => <button key={account.id} type="button" role="tab"
      aria-selected={value === account.id} tabIndex={value === account.id ? 0 : -1}
      className="instagram-account-tab" onClick={() => select(account.id, index)}
      onKeyDown={(event) => {
        let next = index;
        if (event.key === 'ArrowLeft') next = (index + 1) % options.length;
        else if (event.key === 'ArrowRight') next = (index - 1 + options.length) % options.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = options.length - 1;
        else return;
        event.preventDefault(); select(options[next].id, next, true);
      }}>
      <Avatar size={30} src={account.profile_photo_url || undefined} icon={account.id === 'all' ? <AppstoreOutlined /> : <InstagramOutlined />} />
      <span className="min-w-0 text-right"><span className="block truncate text-sm font-semibold" dir={account.id === 'all' ? 'rtl' : 'ltr'}>
        {account.id === 'all' ? account.username : `@${account.username}`}
      </span>{account.display_name ? <span className="block truncate text-xs opacity-70">{account.display_name}</span> : null}</span>
      {account.id === 'all' && total !== undefined ? <span className="instagram-account-count">{total.toLocaleString('fa-IR')}</span> : null}
    </button>)}
  </div>;
}
