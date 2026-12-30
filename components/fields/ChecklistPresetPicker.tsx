import { useEffect, useState } from 'react';
import { App, Button, Input, List, Modal } from 'antd';
import { SnippetsOutlined } from '@ant-design/icons';
import { supabase } from '../../supabaseClient';
import { getSelectedOrganizationId } from '../../utils/organizationContext';
import { fetchSessionBootstrap } from '../../utils/sessionCache';

type Preset = { id: string; title: string; items: string[] };
export default function ChecklistPresetPicker({ onApply }: { onApply: (titles: string[]) => void }) {
  const selectedOrg = getSelectedOrganizationId();
  const [org, setOrg] = useState<string | null>(selectedOrg);
  const { message } = App.useApp();
  const [open, setOpen] = useState(false);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [editing, setEditing] = useState<string>();
  const [title, setTitle] = useState('');
  const [lines, setLines] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setOpen(false);
    setPresets([]);
    setBusy(false);
    setTitle('');
    setLines('');
    setEditing(undefined);
    setOrg(selectedOrg);
    if (!selectedOrg) void fetchSessionBootstrap(supabase).then(result => {
      if (active) setOrg(result.orgId || null);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [selectedOrg]);
  const load = async () => {
    if (!org) return;
    setBusy(true);
    const { data, error } = await supabase.from('task_checklist_presets').select('id,title,items').eq('org_id', org).order('title').limit(100);
    if (getSelectedOrganizationId() !== selectedOrg) return;
    setBusy(false);
    if (error) { message.error('دریافت چک‌لیست‌های آماده انجام نشد.'); return; }
    setPresets((data || []) as Preset[]);
  };
  const save = async () => {
    const items = lines.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (!org || !title.trim() || !items.length || items.length > 100 || items.some(item => item.length > 300)) {
      message.warning('نام و بین ۱ تا ۱۰۰ ردیف معتبر وارد کنید.');
      return;
    }
    setBusy(true);
    const values = { title: title.trim(), items };
    const table = supabase.from('task_checklist_presets');
    const { error } = await (editing ? table.update(values).eq('org_id', org).eq('id', editing) : table.insert({ ...values, org_id: org }));
    if (getSelectedOrganizationId() !== selectedOrg) return;
    setBusy(false);
    if (error) { message.error('ذخیرهٔ چک‌لیست آماده انجام نشد.'); return; }
    setTitle('');
    setLines('');
    setEditing(undefined);
    await load();
  };
  return <>
    <Button size="small" type="text" disabled={!org} icon={<SnippetsOutlined />} aria-label="چک‌لیست‌های آماده" title="چک‌لیست‌های آماده"
      onClick={() => { setOpen(true); void load(); }} />
    <Modal title="چک‌لیست‌های آماده" zIndex={17100} open={open} footer={null} onCancel={() => setOpen(false)}>
      <List loading={busy} pagination={presets.length > 5 ? { pageSize: 5 } : false} dataSource={presets}
        renderItem={preset => <List.Item key={preset.id} actions={[
          <Button key="edit" type="link" onClick={() => { setEditing(preset.id); setTitle(preset.title); setLines(preset.items.join('\n')); }}>ویرایش</Button>,
          <Button key="use" type="primary" size="small" onClick={() => { if (getSelectedOrganizationId() === selectedOrg) onApply(preset.items); setOpen(false); }}>افزودن ردیف‌ها</Button>,
        ]}><List.Item.Meta title={preset.title} description={preset.items.slice(0, 3).join('، ')} /></List.Item>} />
      <div className="mt-4 space-y-2">
        <Input aria-label="نام چک‌لیست آماده" placeholder="نام چک‌لیست آماده" maxLength={120} value={title} onChange={event => setTitle(event.target.value)} />
        <Input.TextArea aria-label="ردیف‌های چک‌لیست آماده" placeholder="هر مورد در یک خط" rows={3} value={lines} onChange={event => setLines(event.target.value)} />
        <Button type="primary" loading={busy} onClick={() => void save()}>{editing ? 'ذخیرهٔ تغییرات' : 'ذخیرهٔ چک‌لیست آماده'}</Button>
      </div>
    </Modal>
  </>;
}
