import { buildRecordTitleSelectColumns, runSelectWithCompatibleColumns } from '../../utils/selectCompat';
import { useEffect, useState } from 'react';
import { Button, Tooltip } from 'antd';
import { EditOutlined, UserSwitchOutlined } from '@ant-design/icons';
import { supabase } from '../../supabaseClient';
import { MODULES } from '../../moduleRegistry';
import { getRecordTitle } from '../../utils/recordTitle';
import RelatedRecordPopover from '../RelatedRecordPopover';

type Link = { id: string; target_module_id: string; target_record_id: string; title: string };
export default function InstagramRelatedContacts({ conversationId, revision, canEdit, hideEmptyAction=false, onEdit }: {
  conversationId: string; revision: number; canEdit: boolean; hideEmptyAction?:boolean; onEdit: () => void;
}) {
  const [links, setLinks] = useState<Link[]>([]), [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true; setLinks([]); setLoading(true);
    void (async () => {
      const { data, error } = await supabase.rpc('instagram_identity_links', { p_conversation: conversationId });
      if (error) { if (active) setLoading(false); return; }
      const rows = await Promise.all((data || []).map(async (row:any) => {
        const config = MODULES[row.target_module_id];
        if (!config) return null;
        const response = await runSelectWithCompatibleColumns({
          cacheKey:`instagram-related-title:${row.target_module_id}`,columns:buildRecordTitleSelectColumns(row.target_module_id),
          execute:columns=>supabase.from(config.table || row.target_module_id).select(columns).eq('id',row.target_record_id).maybeSingle(),
        });
        const record=response.data;
        return record ? { ...row, title: getRecordTitle(record, config, { fallback: 'مخاطب مرتبط' }) } : { ...row, title: 'مخاطب مرتبط' };
      }));
      if (active) { setLinks(rows.filter(Boolean) as Link[]); setLoading(false); }
    })();
    return () => { active = false; };
  }, [conversationId, revision]);
  if (!links.length && hideEmptyAction) return null;
  return <div className="flex min-w-0 items-center gap-2 text-xs">
    {links.length ? <><span className="shrink-0 text-slate-500">مخاطب مرتبط:</span><div className="flex min-w-0 gap-2 overflow-x-auto">{links.map(link =>
      <RelatedRecordPopover key={link.id} moduleId={link.target_module_id} recordId={link.target_record_id} label={link.title}>
        <span className="block max-w-48 cursor-pointer truncate font-semibold text-[rgb(var(--brand-700-rgb))] underline decoration-dotted underline-offset-4 dark:text-[rgb(var(--brand-300-rgb))]">{link.title}</span>
      </RelatedRecordPopover>)}</div>{canEdit && !hideEmptyAction ? <Tooltip title="ویرایش اتصال مخاطب"><Button type="text" aria-label="ویرایش اتصال مخاطب" icon={<EditOutlined />} onClick={onEdit} /></Tooltip> : null}</> :
      canEdit ? <Button type="text" loading={loading} icon={<UserSwitchOutlined />} onClick={onEdit}>اتصال مخاطب</Button> : null}
  </div>;
}
