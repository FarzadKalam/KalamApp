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
    if(!mode||!conversationId)return;
    let active=true;setLoading(true);setTags([]);setUsers([]);setRoles([]);
    void (async()=>{
      const ids=initialTags.filter(value=>/^[0-9a-f-]{36}$/i.test(value));
      const [recordTags,catalog,grants]=await Promise.all([
        supabase.from('record_tags').select('tags(id,title,color)').eq('module_id','instagram_conversations').eq('record_id',conversationId),
        ids.length?supabase.from('tags').select('id,title,color').in('id',ids):Promise.resolve({data:[],error:null}),
        mode!=='tags'&&canManageAccess?supabase.from('instagram_conversation_access_grants').select('grantee_type,grantee_id').eq('conversation_id',conversationId):Promise.resolve({data:[],error:null}),
      ]);
      if(!active)return;
      if(recordTags.error||catalog.error||grants.error)throw recordTags.error||catalog.error||grants.error;
      const known=new Map<string,any>((catalog.data||[]).map((tag:any)=>[tag.id,tag]));
      for(const row of recordTags.data||[])if((row as any).tags)known.set((row as any).tags.id,(row as any).tags);
      const chosen=initialTags.map(value=>known.get(value)||{id:value,title:/^[0-9a-f-]{36}$/i.test(value)?'برچسب پیشین':value,color:'default'});
      setTags(chosen);
      setUsers((grants.data||[]).filter(row=>row.grantee_type==='user').map(row=>row.grantee_id));
      setRoles((grants.data||[]).filter(row=>row.grantee_type==='role').map(row=>row.grantee_id));
    })().catch(error=>{if(active){message.error(toFaErrorMessage(error,'دریافت تنظیمات گفتگو ناموفق بود.'));onClose();}})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
    // Keep the draft stable while this editor is open.
  },[mode,conversationId]);
  const save = async () => {
    setSaving(true);
    try {
      const { error } = await supabase.rpc('instagram_save_conversation_details', {
        p_conversation: conversationId,
        ...(mode !== 'access' ? {p_tags:tags.map(tag=>/^[0-9a-f-]{36}$/i.test(tag.id)&&tag.title!=='برچسب پیشین'?tag:tag.title==='برچسب پیشین'?tag.id:tag.title)} : {}),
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
