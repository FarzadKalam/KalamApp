import {useEffect,useMemo,useState} from 'react';
import {App,Alert,Button,Collapse,Input,Modal,Radio,Space,Tabs} from 'antd';
import {DeleteOutlined,PlusOutlined} from '@ant-design/icons';
import AdaptiveIdentityPicker from '../AdaptiveIdentityPicker';
import WorkflowConditionsGroup from '../workflows/WorkflowConditionsGroup';
import {getWorkflowConditionFields} from '../../utils/workflowHelpers';
import {getWorkflowOperatorOptions,getDefaultWorkflowOperator} from '../../utils/filterUtils';
import {loadWorkflowConditionEditorOptions} from '../../utils/workflowConditionOptions';
import {resolveModalPopupContainer} from '../../utils/popupContainer';
import {toFaErrorMessage} from '../../utils/errorMessageFa';
import {supabase} from '../../supabaseClient';
import type {WorkflowCondition} from '../../utils/workflowTypes';

type Rule={id:string;title:string;scope:'direct'|'comments';user_ids:string[];role_ids:string[];conditions_all:WorkflowCondition[];conditions_any:WorkflowCondition[]};
export default function InstagramPageAccessModal({account,onClose}:{account:{id:string;username:string};onClose:()=>void}) {
 const {message}=App.useApp();
 const [rules,setRules]=useState<Rule[]>([]),[scope,setScope]=useState<'direct'|'comments'>('direct');
 const [modes,setModes]=useState({direct:'inherit',comments:'inherit'}),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false);
 const [options,setOptions]=useState<any>({dynamicOptions:{},relationOptions:{}});
 const moduleId=scope==='direct'?'instagram_conversations':'instagram_comments';
 const fields=useMemo(()=>getWorkflowConditionFields(moduleId).filter(field=>['tags','status','priority','assignee_user_id','assignee_role_id','linked_assignee_is_me','linked_assignee_is_my_role'].includes(field.key)),[moduleId]);
 useEffect(()=>{let active=true;void loadWorkflowConditionEditorOptions(moduleId,fields).then(value=>{if(active)setOptions(value);}).catch(()=>{});return()=>{active=false;};},[fields,moduleId]);
 useEffect(()=>{let active=true;void supabase.from('instagram_account_access_policies').select('direct_mode,comments_mode,rules').eq('account_id',account.id).maybeSingle().then(({data,error})=>{
  if(!active)return;if(error){message.error(toFaErrorMessage(error,'دریافت دسترسی پیج ناموفق بود.'));onClose();return;}
  setModes({direct:data?.direct_mode||'inherit',comments:data?.comments_mode||'inherit'});setRules((data?.rules||[]) as Rule[]);setLoading(false);
 });return()=>{active=false;};},[account.id]);
 const update=(id:string,patch:Partial<Rule>)=>setRules(current=>current.map(rule=>rule.id===id?{...rule,...patch}:rule));
 const save=async()=>{setSaving(true);try{
  const {error}=await supabase.rpc('instagram_save_page_access',{p_account:account.id,p_direct:modes.direct,p_comments:modes.comments,p_rules:rules});
  if(error)throw error;message.success('دسترسی پیج ذخیره شد.');onClose();
 }catch(error){message.error(toFaErrorMessage(error,'ذخیرهٔ دسترسی پیج ناموفق بود.'));}finally{setSaving(false);}};
 return <Modal open title={<span>دسترسی پیج <b dir="ltr">@{account.username}</b></span>} width={850} onCancel={onClose} onOk={()=>void save()} confirmLoading={saving} okButtonProps={{disabled:loading}} okText="ذخیره" cancelText="انصراف" destroyOnHidden>
  <Alert type="info" showIcon className="mb-3" message="دسترسی اختصاصی هر پیج" description="در حالت سفارشی، افراد، نقش‌ها و شرط‌های این پیج جایگزین محدودهٔ سراسری می‌شوند. مجوز پایهٔ مشاهده، ارسال و امکانات اشتراک همچنان از تنظیمات مرکزی پیروی می‌کند." />
  <Tabs activeKey={scope} onChange={key=>setScope(key as any)} items={[{key:'direct',label:'دایرکت‌ها'},{key:'comments',label:'کامنت‌ها'}]} />
  <Radio.Group disabled={loading} value={modes[scope]} onChange={event=>setModes(current=>({...current,[scope]:event.target.value}))} options={[{value:'inherit',label:'پیروی از دسترسی سراسری'},{value:'custom',label:'دسترسی سفارشی این پیج'}]} />
  {modes[scope]==='custom'?<div className="mt-4 space-y-3">
   <Alert type="warning" message="هر فرد باید حداقل یکی از قانون‌های زیر را داشته باشد. بدون قانون، دسترسی این بخش بسته است؛ مدیر تازه سیستم همچنان دسترسی مدیریتی دارد." />
   <Collapse items={rules.filter(rule=>rule.scope===scope).map(rule=>({key:rule.id,label:rule.title||'قانون دسترسی',children:<div className="space-y-4" dir="rtl">
    <Input value={rule.title} onChange={event=>update(rule.id,{title:event.target.value})} placeholder="عنوان قانون" />
    <div><div className="mb-1">افراد مجاز</div><AdaptiveIdentityPicker className="w-full" scopes={['user']} mode="multiple" valueMode="raw" value={rule.user_ids} onChange={value=>update(rule.id,{user_ids:(Array.isArray(value)?value:[]).map(String)})} getPopupContainer={resolveModalPopupContainer} modalContainer={resolveModalPopupContainer} preferLocalPopupContainer /></div>
    <div><div className="mb-1">نقش‌های مجاز</div><AdaptiveIdentityPicker className="w-full" scopes={['role']} mode="multiple" valueMode="raw" value={rule.role_ids} onChange={value=>update(rule.id,{role_ids:(Array.isArray(value)?value:[]).map(String)})} getPopupContainer={resolveModalPopupContainer} modalContainer={resolveModalPopupContainer} preferLocalPopupContainer /></div>
    {(['conditions_all','conditions_any'] as const).map(kind=><div key={kind}><div className="mb-2 text-sm">{kind==='conditions_all'?'همهٔ این شرط‌ها برقرار باشند':'حداقل یکی از این شرط‌ها برقرار باشد'}</div>
     <WorkflowConditionsGroup value={rule[kind]} onChange={value=>update(rule.id,{[kind]:value})} fields={fields} dynamicOptions={options.dynamicOptions} relationOptions={options.relationOptions}
      getOperatorOptions={field=>getWorkflowOperatorOptions(field).filter(option=>['eq','neq','contains','not_contains','in','not_in','is_null','not_null','is_true','is_false'].includes(String(option.value)))} getDefaultOperator={getDefaultWorkflowOperator} popupContainer={resolveModalPopupContainer} overlayZIndexBase={2000} />
    </div>)}
    <Button danger icon={<DeleteOutlined />} onClick={()=>setRules(current=>current.filter(item=>item.id!==rule.id))}>حذف قانون</Button>
   </div>}))} />
   <Space><Button icon={<PlusOutlined />} disabled={rules.length>=100} onClick={()=>setRules(current=>[...current,{id:crypto.randomUUID(),title:'قانون دسترسی جدید',scope,user_ids:[],role_ids:[],conditions_all:[],conditions_any:[]}])}>افزودن قانون</Button></Space>
  </div>:null}
 </Modal>;
}
