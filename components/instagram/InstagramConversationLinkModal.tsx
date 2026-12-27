import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, App, Button, Modal, Radio } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { FieldType } from '../../types';
import SmartFieldRenderer, { RelationQuickCreateHost } from '../SmartFieldRenderer';
import { resolveModalPopupContainer,resolveParentOverlayZIndex } from '../../utils/popupContainer';
import { supabase } from '../../supabaseClient';
import {fetchSessionBootstrap} from '../../utils/sessionCache';
import {buildInstagramContactDraft,type InstagramDraftMessage} from '../../utils/instagramContactDraft';
import {toFaErrorMessage} from '../../utils/errorMessageFa';

type LinkTarget = { id?: string; target_module_id: 'customers' | 'marketing_leads' | 'suppliers' | 'employees'; target_record_id: string | null };

const targetModules: Array<{ value: LinkTarget['target_module_id']; label: string }> = [
  { value: 'customers', label: 'مشتری' },
  { value: 'marketing_leads', label: 'لید' },
  { value: 'suppliers', label: 'تأمین‌کننده' },
  { value: 'employees', label: 'کارمند' },
];

const relationField = (targetModule: LinkTarget['target_module_id']) => ({
  key: `instagram_link_${targetModule}`,
  type: FieldType.RELATION,
  labels: { fa: 'رکورد مرتبط' },
  label: 'رکورد مرتبط',
  relationConfig: { targetModule },
} as any);

const InstagramConversationLinkModal: React.FC<{
  open: boolean;
  conversationId: string | null;
  contactName?: string | null;
  username?: string | null;
  onClose: () => void;
  requireInvoiceCustomer?: boolean;
  onSaved: (customerId?: string) => void | Promise<void>;
  onCreateCustomer?: () => void;
}> = ({ open, conversationId, contactName, username, onClose, onSaved, requireInvoiceCustomer }) => {
  const { message } = App.useApp();
  const [targets, setTargets] = useState<LinkTarget[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState<'customers' | 'marketing_leads' | null>(null);
  const [preparing,setPreparing]=useState<'customers'|'marketing_leads'|null>(null);
  const [createDraft,setCreateDraft]=useState<Record<string,unknown>>({}),[createLayer,setCreateLayer]=useState(12600);
  const draftGeneration=useRef(0);
  useEffect(()=>{draftGeneration.current+=1;setCreating(null);setPreparing(null);setCreateDraft({});return()=>{draftGeneration.current+=1;};},[open,conversationId]);

  const beginCreate=async(moduleId:'customers'|'marketing_leads',trigger:HTMLElement)=>{
    if(!conversationId||preparing)return;
    const generation=++draftGeneration.current;
    setCreateLayer(Math.max(12600,resolveParentOverlayZIndex(trigger)+40));setPreparing(moduleId);
    let messages:InstagramDraftMessage[]=[];
    try {
      const snapshot=await fetchSessionBootstrap(supabase),orgId=String(snapshot.orgId||'');
      if(!orgId)throw new Error('سازمان فعال مشخص نیست.');
      const {data,error}=await supabase.from('instagram_messages').select('org_id,conversation_id,direction,message_type,content_text,typed_text:provider_payload->message->>text')
        .eq('org_id',orgId).eq('conversation_id',conversationId).eq('direction','inbound')
        .order('created_at',{ascending:false}).order('id',{ascending:false}).limit(10);
      if(error)throw error;
      messages=(data||[]).filter(row=>row.org_id===orgId&&row.conversation_id===conversationId&&row.direction==='inbound');
    }catch(error){if(draftGeneration.current===generation)message.warning(toFaErrorMessage(error,'دریافت شماره از پیام‌ها انجام نشد؛ آن را در فرم وارد کنید.'));}
    if(draftGeneration.current!==generation)return;
    setCreateDraft(buildInstagramContactDraft(moduleId,{name:contactName,username},messages));setCreating(moduleId);setPreparing(null);
  };

  useEffect(() => {
    if (!open || !conversationId) return;
    let active = true;
    setLoaded(false);
    setLoading(true);
    void (async () => {
      try {
        const { data, error } = await supabase.rpc('instagram_identity_links', { p_conversation: conversationId });
        if (!active) return;
        if (error) {
          message.error(error.message || 'اتصال‌های مخاطب بارگذاری نشد.');
          return;
        }
        setLoaded(true);
        setTargets((data || []).map((item: any) => ({
          id: item.id,
          target_module_id: item.target_module_id,
          target_record_id: item.target_record_id,
        })));
      } catch (error) {
        if (active) {
          message.error(error instanceof Error ? error.message : 'اتصال‌های مخاطب بارگذاری نشد.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [conversationId, message, open]);

  const validTargets = useMemo(() => targets.filter((item) => item.target_record_id), [targets]);
  const updateTarget = (index: number, patch: Partial<LinkTarget>) => setTargets((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));

  const [invoiceChoice, setInvoiceChoice] = useState<string | null>(null);
  const customers = validTargets.filter(item => item.target_module_id === 'customers');
  const save = async () => {
    if (!conversationId || !loaded || loading || saving) return;
    const selected = customers.length === 1 ? customers[0] : customers.find(item => item.target_record_id === invoiceChoice);
    if (requireInvoiceCustomer && !selected) {
      message.warning('برای صدور فاکتور یک مشتری انتخاب یا ثبت کنید.');
      return;
    }
    const generation = draftGeneration.current;
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke('instagram-boxapi', {
        body: { action: 'save_conversation_links', conversationId, targets: validTargets.map(({ target_module_id, target_record_id }) => ({ target_module_id, target_record_id })) },
      });
      if (error || data?.success === false) throw new Error(data?.message || error?.message || 'ذخیره اتصال مخاطب ناموفق بود.');
      message.success('اتصال مخاطب ذخیره شد.');
      if (generation !== draftGeneration.current) return;
      await onSaved(selected?.target_record_id || undefined);
      onClose();
    } catch (error: any) { message.error(error?.message || 'ذخیره اتصال مخاطب ناموفق بود.'); }
    finally { setSaving(false); }
  };

  return <><Modal open={open} title="اتصال گفتگوی اینستاگرام به مخاطب" onCancel={onClose} onOk={() => void save()} okButtonProps={{ disabled: !loaded || loading }} okText={requireInvoiceCustomer ? "ذخیره و صدور فاکتور" : "ذخیره اتصال"} cancelText="انصراف" confirmLoading={saving} destroyOnHidden width={620}>
    <div className="space-y-3" dir="rtl">
      <Alert showIcon type="info" message={contactName ? `گفتگوی ${contactName} را به رکوردهای سازمان متصل کنید.` : 'این گفتگو را به رکوردهای سازمان متصل کنید.'} description={requireInvoiceCustomer ? "برای صدور فاکتور یک مشتری موجود را انتخاب کنید یا مشتری جدید ثبت کنید." : "مشتری و لید را هم‌زمان انتخاب کنید. اتصال نام کاربری در پیج‌های همین سازمان مشترک می‌شود؛ حذف ردیف، اتصال را برمی‌دارد."} />
      {loading ? <div className="py-5 text-center text-sm text-slate-400">در حال بارگذاری اتصال‌ها…</div> : null}
      {!loading && targets.map((target, index) => <div key={target.id || `new-${index}`} className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
        <div className="mb-3 flex items-center justify-between gap-2"><Radio.Group value={target.target_module_id} optionType="button" buttonStyle="solid" options={targetModules} onChange={(event) => updateTarget(index, { target_module_id: event.target.value, target_record_id: null })} /><Button type="text" danger icon={<DeleteOutlined />} aria-label="حذف اتصال" onClick={() => setTargets((current) => current.filter((_, itemIndex) => itemIndex !== index))} /></div>
        {requireInvoiceCustomer && customers.length > 1 && target.target_module_id === 'customers' && target.target_record_id && (
          <Radio checked={invoiceChoice === target.target_record_id} onChange={() => setInvoiceChoice(target.target_record_id)}>مشتری این فاکتور</Radio>
        )}
        <SmartFieldRenderer field={relationField(target.target_module_id)} value={target.target_record_id || undefined} onChange={(value: any) => updateTarget(index, { target_record_id: String(value || '').trim() || null })} forceEditMode compactMode overlayZIndexBase={15320} popupContainer={resolveModalPopupContainer} preferLocalPopupContainer />
      </div>)}
      {!loading ? <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Button type="dashed" icon={<PlusOutlined />} onClick={() => setTargets(current => [...current, { target_module_id: 'customers', target_record_id: null }])}>اتصال به مشتری موجود</Button>
        <Button type="dashed" icon={<PlusOutlined />} onClick={() => setTargets(current => [...current, { target_module_id: 'marketing_leads', target_record_id: null }])}>اتصال به لید موجود</Button>
        <Button loading={preparing==='customers'} disabled={Boolean(preparing)} onClick={event=>void beginCreate('customers',event.currentTarget)}>ثبت مشتری از این دایرکت</Button>
        <Button loading={preparing==='marketing_leads'} disabled={Boolean(preparing)} onClick={event=>void beginCreate('marketing_leads',event.currentTarget)}>ثبت لید از این دایرکت</Button>
      </div> : null}
    </div>
  </Modal>
    <RelationQuickCreateHost open={Boolean(creating)} targetModuleId={creating} label={creating === 'customers' ? 'مشتری' : 'لید'}
      initialValues={createDraft} overlayZIndexBase={createLayer} fullCreateOverlayZIndex={createLayer+20}
      onCancel={() => setCreating(null)} onCreated={record => {
        if (record.id && creating) setTargets(current => [...current, { target_module_id: creating, target_record_id: String(record.id) }]);
        setCreating(null);
      }} />
  </>;
};

export default InstagramConversationLinkModal;
