import React from 'react';
import { Button, Popover, Tag } from 'antd';

export type InstagramTagCatalog = Record<string, { title: string; color?: string | null }>;

const InstagramConversationTags: React.FC<{
  values?: string[];
  catalog: InstagramTagCatalog;
  compact?: boolean;
}> = ({ values = [], catalog, compact = false }) => {
  const unique = Array.from(new Set(values.filter(Boolean)));
  const renderTag = (value: string) => {
    const tag = catalog[value];
    const title = tag?.title || (/^[0-9a-f-]{36}$/i.test(value) ? 'برچسب' : value);
    return <Tag key={value} color={tag?.color || undefined} className="!m-0 !max-w-40 !truncate !rounded-full">{title}</Tag>;
  };
  const visible = compact ? unique.slice(0, 1) : unique;
  const remaining = compact ? unique.slice(1) : [];
  return <span className="inline-flex min-w-0 flex-wrap items-center gap-1" onClick={event => event.stopPropagation()} onKeyDown={event=>event.stopPropagation()}>
    {visible.map(renderTag)}
    {remaining.length ? <Popover trigger={['hover', 'click']} placement="top" content={<div className="flex max-w-72 flex-wrap gap-1 p-1" dir="rtl">{remaining.map(renderTag)}</div>}>
      <Button className="instagram-tag-overflow" type="text" size="small" aria-label={`نمایش ${remaining.length} برچسب دیگر`} dir="ltr">+{remaining.length.toLocaleString('fa-IR')}</Button>
    </Popover> : null}
  </span>;
};

export default InstagramConversationTags;
