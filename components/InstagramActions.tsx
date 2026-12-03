import { Button, Input, Tooltip } from 'antd';
import { InstagramOutlined, MessageOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { instagramProfileUrl, normalizeInstagramUsername } from '../shared/instagramIdentity';

export function InstagramActions({ value }: { value: unknown }) {
  const navigate = useNavigate();
  const username = normalizeInstagramUsername(value);
  if (!username) return <span className="text-gray-400">—</span>;
  return <span className="inline-flex min-w-0 items-center gap-1" onClick={event => event.stopPropagation()}>
    <a href={instagramProfileUrl(username)} target="_blank" rel="noopener noreferrer" dir="ltr"
      className="truncate font-medium text-[rgb(var(--brand-700-rgb))] hover:underline dark:text-[rgb(var(--brand-300-rgb))]">@{username}</a>
    <Tooltip title="گفتگوی اینستاگرام"><Button type="text" aria-label={`گفتگوی اینستاگرام با ${username}`} icon={<MessageOutlined />}
      onClick={() => navigate(`/instagram?recipient=${encodeURIComponent(username)}`)} /></Tooltip>
  </span>;
}

export function InstagramFieldInput({ value, onChange, disabled, placeholder }: {
  value: unknown; onChange: (value: string) => void; disabled?: boolean; placeholder?: string;
}) {
  return <Input value={String(value || '')} dir="ltr" prefix={<InstagramOutlined />} disabled={disabled}
    placeholder={placeholder || 'نام کاربری اینستاگرام'} allowClear autoCapitalize="none" autoCorrect="off" spellCheck={false}
    onChange={event => onChange(event.target.value)}
    onBlur={event => { const normalized = normalizeInstagramUsername(event.target.value); if (normalized) onChange(normalized); }} />;
}
