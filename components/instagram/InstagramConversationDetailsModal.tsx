import { useEffect, useState } from 'react';
import { Alert, App, Modal, Spin } from 'antd';
import AdaptiveIdentityPicker from '../AdaptiveIdentityPicker';
import TagInput from '../TagInput';
import { supabase } from '../../supabaseClient';
import { resolveModalPopupContainer } from '../../utils/popupContainer';
import { toFaErrorMessage } from '../../utils/errorMessageFa';

export default function InstagramConversationDetailsModal({ conversationId, mode, initialTags, onClose, onSaved, canManageAccess=true }: {
  conversationId: string; mode: 'tags' | 'access' | 'edit' | null; canManageAccess?:boolean; initialTags: string[];
  onClose: () => void; onSaved: () => void | Promise<void>;
}) {
  const { message } = App.useApp();
  const [users, setUsers] = useState<string[]>([]), [roles, setRoles] = useState<string[]>([]);
  const [tags, setTags] = useState<Array<{id:string;title:string;color:string}>>([]), [loading, setLoading] = useState(false), [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!mode || !conversationId) return;
    setTags(initialTags.map(title=>({id:title,title,color:'default'}))); setUsers([]); setRoles([]);
    if (mode !== 'access') {
      void supabase.from('record_tags').select('tags(id,title,color)').eq('module_id','instagram_conversations').eq('record_id',conversationId).then(({data,error})=>{
        if(!error && data?.length)setTags(data.map((row:any)=>row.tags).filter(Boolean));
      });
      if(mode!=='edit' || !canManageAccess)return;
    }
    let active = true; setLoading(true);
    void Promise.resolve(supabase.from('instagram_conversation_access_grants').select('grantee_type,grantee_id').eq('conversation_id', conversationId))
      .then(({ data, error }) => {
        if (!active) return;
        if (error) { message.error(toFaErrorMessage(error, 'دسترسی‌های گفتگو دریافت نشد.')); onClose(); return; }
        setUsers((data || []).filter(row => row.grantee_type === 'user').map(row => row.grantee_id));
        setRoles((data || []).filter(row => row.grantee_type === 'role').map(row => row.grantee_id));
      }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // Tags are a snapshot of this opening, not a draft that realtime reloads may replace.
  }, [mode, conversationId]);
  const save = async () => {
    setSaving(true);
    try {
      const { error } = await supabase.rpc('instagram_save_conversation_details', {
        p_conversation: conversationId,
        ...(mode !== 'access' ? {p_tags:tags} : {}),
        ...(mode!=='tags' && canManageAccess?{p_users:users,p_roles:roles}:{}),
      });
      if (error) throw error;
      await onSaved(); onClose(); message.success('تغییرات گفتگو ذخیره شد.');
    } catch (error) { message.error(toFaErrorMessage(error, 'ذخیرهٔ تغییرات گفتگو ناموفق بود.')); }
    finally { setSaving(false); }
  };
  return <Modal open={Boolean(mode)} title={mode==='edit'?'ویرایش گفتگو':mode === 'tags' ? 'برچسب‌های گفتگو' : 'دسترسی به گفتگو'} onCancel={onClose}
    onOk={() => void save()} okText="ذخیره" cancelText="انصراف" confirmLoading={saving} okButtonProps={{ disabled: loading }} destroyOnHidden>
    {loading ? <Spin /> : <div className="space-y-4">
      {mode!=='access'?<div><div className="mb-2">برچسب‌های گفتگو</div><TagInput moduleId="instagram_conversations" initialTags={tags} onChange={value=>setTags(value || [])} /></div>:null}
      {mode!=='tags' && canManageAccess?<div className="space-y-4">
      <Alert type="info" showIcon message="دسترسی اختصاصی گفتگو" description="افراد و نقش‌های انتخاب‌شده، در کنار محدودهٔ نقش، به این گفتگو دسترسی می‌گیرند. اجازهٔ مشاهدهٔ دایرکت و شرط‌های پیشرفتهٔ نقش همچنان بررسی می‌شوند." />
      <div><div className="mb-2">افراد مجاز</div><AdaptiveIdentityPicker mode="multiple" scopes={['user']} valueMode="raw" value={users}
        onChange={value => setUsers((Array.isArray(value) ? value : []).map(String))} placeholder="انتخاب افراد" className="w-full"
        getPopupContainer={resolveModalPopupContainer} modalContainer={resolveModalPopupContainer} preferLocalPopupContainer /></div>
      <div><div className="mb-2">نقش‌های مجاز</div><AdaptiveIdentityPicker mode="multiple" scopes={['role']} valueMode="raw" value={roles}
        onChange={value => setRoles((Array.isArray(value) ? value : []).map(String))} placeholder="انتخاب نقش‌ها" className="w-full"
        getPopupContainer={resolveModalPopupContainer} modalContainer={resolveModalPopupContainer} preferLocalPopupContainer /></div>
    </div>:null}</div>}
  </Modal>;
}
