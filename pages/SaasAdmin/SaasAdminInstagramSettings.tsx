import React,{useCallback,useEffect,useState} from 'react';
import { Alert,Button,Card,Form,Input,Modal,Popconfirm,Select,Space,Switch,Table,Tag,Typography } from 'antd';
import { invokeInstagram } from '../../utils/instagramConnections';
import { appFeedback } from '../../utils/appFeedback';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import { fetchCurrentUserRoleContext } from '../../utils/permissions';
import { supabase } from '../../supabaseClient';
export default function SaasAdminInstagramSettings() {
  const [data,setData]=useState<any>({providers:[],accounts:[],clients:[],grants:[]});
  const [busy,setBusy]=useState(false),[editing,setEditing]=useState<any>(null),[open,setOpen]=useState(false),[canEdit,setCanEdit]=useState(false);
  const [bridge,setBridge]=useState(false),[selected,setSelected]=useState<string[]>([]),[token,setToken]=useState('');
  const [form]=Form.useForm();
  const load=useCallback(async()=>{setBusy(true);try{setData(await invokeInstagram({action:'admin_list'}));}catch(e){appFeedback.error(toFaErrorMessage(e,'بارگذاری تنظیمات ناموفق بود.'));}finally{setBusy(false);}},[]);
  useEffect(()=>{void load();void fetchCurrentUserRoleContext(supabase).then(ctx=>setCanEdit((ctx as any).permissions?.__saas_admin?.edit===true));},[load]);
  const run=async(body:Record<string,unknown>)=>{setBusy(true);try{const result=await invokeInstagram(body);appFeedback.success('عملیات انجام شد.');await load();return result;}catch(e){appFeedback.error(toFaErrorMessage(e,'عملیات ناموفق بود.'));return null;}finally{setBusy(false);}};
  const edit=(row?:any)=>{setEditing(row||null);form.resetFields();form.setFieldsValue({name:row?.name||'',billingMode:row?.billingMode||'enterprise',callbackOrigin:row?.callbackUrl?new URL(row.callbackUrl).origin:'https://app.tazesystem.ir',isActive:row?.isActive||false,warningDays:row?.warningDays||[7,3,1]});setOpen(true);};
  const save=async()=>{try{const values=await form.validateFields();if(await run({action:'admin_save',providerId:editing?.id,...values}))setOpen(false);}catch{/* form validation */}};
  return <div className="space-y-4" dir="rtl">
    <Typography.Title level={3}>اتصال مرکزی اینستاگرام</Typography.Title>
    <Alert showIcon type="info" message="مدیریت تأمین سرویس" description="مشتریان ماهانه پرداخت می‌کنند؛ هزینهٔ روزانهٔ حساب سازمانی از کیف پول مرکزی تأمین می‌شود. تنظیم این صفحه، پیج تازه‌ای را خودکار متصل نمی‌کند."/>
    <Space wrap><Button loading={busy} onClick={()=>void load()}>به‌روزرسانی</Button><Button type="primary" disabled={!canEdit} onClick={()=>edit()}>افزودن سرویس مرکزی</Button><Button disabled={!canEdit} onClick={()=>setBridge(true)}>اشتراک پیج با استودیو</Button></Space>
    {data.legacy?.length?<Card title="ارتقای اتصال موجود با حفظ سابقه"><Space wrap>{data.legacy.map((row:any)=><Space key={row.id}><Button disabled={!canEdit} onClick={()=>edit(row)}>تنظیم {row.name}</Button><Button disabled={!canEdit} onClick={()=>void run({action:'admin_check',providerId:row.id})}>بررسی سلامت</Button><Button disabled={!canEdit} onClick={()=>void run({action:'admin_promote',providerId:row.id})}>مرکزی‌کردن</Button></Space>)}</Space><p className="mt-2 text-xs text-slate-500">کلید و پیج‌های فعلی حفظ می‌شوند؛ پس از ارتقا، توکن خرید و امضای وب‌هوک را ثبت و سلامت حساب را بررسی کنید.</p></Card>:null}
    {data.providers.map((row:any)=><Card key={row.id} title={row.name} extra={<Button disabled={!canEdit} onClick={()=>edit(row)}>ویرایش</Button>}>
      <Space wrap><Tag color={row.isActive?'green':'default'}>{row.isActive?'فعال':'غیرفعال'}</Tag><span>کلید اتصال: {row.hasApiKey?'ثبت شده':'ثبت نشده'}</span><span>کلید خرید: {row.hasWalletToken?'ثبت شده':'ثبت نشده'}</span><span>امضای وب‌هوک: {row.hasSignatureSecret?'ثبت شده':'ثبت نشده'}</span></Space>
      <div className="my-3 flex flex-wrap gap-4"><span>موجودی: {Number(row.health?.balance||0).toLocaleString('fa-IR')} تومان</span><span>سقف تأمین: {Number(row.health?.limit||0).toLocaleString('fa-IR')}</span>{row.health?.daily_total?<span>هزینهٔ روزانه: {Number(row.health.daily_total).toLocaleString('fa-IR')} تومان</span>:null}</div>
      {row.health?.warning_days?<Alert type="warning" showIcon message={`اعتبار مرکزی کمتر از ${row.health.warning_days.toLocaleString('fa-IR')} روز است؛ کیف پول را شارژ کنید.`}/>:null}
      {row.health?.error?<Alert type="error" message={row.health.error}/>:null}
      <div className="my-3 space-y-2"><label className="block">نشانی بازگشت<Input dir="ltr" value={row.callbackUrl} readOnly/></label><label className="block">نشانی وب‌هوک<Input.Password dir="ltr" value={row.webhookUrl} readOnly/></label></div>
      <Space wrap><Button loading={busy} disabled={!canEdit||!row.isActive} onClick={()=>void run({action:'admin_check',providerId:row.id})}>بررسی و تأیید سلامت حساب</Button>{row.capacityOperation?.status==='uncertain'?<Button disabled={!canEdit} onClick={()=>void run({action:'admin_reconcile',providerId:row.id})}>بررسی نتیجهٔ خرید نامشخص</Button>:null}</Space>
    </Card>)}
    {data.unresolved?.length?<Card title="ارسال‌های نیازمند بررسی"><Alert className="mb-3" type="warning" message="پیش از اقدام، نتیجه را در گزارش سرویس‌دهنده بررسی کنید؛ انتخاب اشتباه می‌تواند پیام را تکراری ارسال کند."/><Table rowKey="id" dataSource={data.unresolved} columns={[
      {title:'پیج',render:(_:unknown,j:any)=>data.accounts.find((a:any)=>a.id===j.account_id)?.username||'پیج متصل'},
      {title:'مبدأ',render:(_:unknown,j:any)=>j.source_app==='studio'?'استودیو کلام تازه':'تازه سیستم'},
      {title:'بررسی',render:(_:unknown,j:any)=><Space><Popconfirm title="عدم ارسال در گزارش سرویس تأیید شده است؟" okText="بله، تلاش دوباره" cancelText="انصراف" onConfirm={()=>void run({action:'admin_resolve_outbound',jobId:j.id,outcome:'not_sent'})}><Button disabled={!canEdit}>تلاش دوباره پس از بررسی</Button></Popconfirm><Button disabled={!canEdit} onClick={()=>{let mid='';Modal.confirm({title:'ثبت پیام ارسال‌شده',content:<label>شناسهٔ پیام تأییدشده در گزارش سرویس<Input onChange={e=>{mid=e.target.value;}}/></label>,okText:'ثبت نتیجه',cancelText:'انصراف',onOk:async()=>{if(!mid.trim())throw new Error('شناسهٔ پیام لازم است.');await run({action:'admin_resolve_outbound',jobId:j.id,outcome:'sent',providerMessageId:mid});}});}}>ثبت ارسال تأییدشده</Button></Space>},
    ]}/></Card>:null}
    <Card title="دسترسی‌های استودیو"><Table rowKey="id" pagination={{pageSize:10}} dataSource={data.clients} columns={[
      {title:'نام اتصال',dataIndex:'name'}, {title:'پیج‌های مجاز',render:(_:unknown,c:any)=>data.grants.filter((g:any)=>g.client_id===c.id).map((g:any)=>data.accounts.find((a:any)=>a.id===g.account_id)?.username).filter(Boolean).join('، ')},
      {title:'وضعیت',render:(_:unknown,c:any)=><Tag>{c.is_active?'فعال':'لغوشده'}</Tag>},
      {title:'مدیریت',render:(_:unknown,c:any)=><Button danger disabled={!canEdit||!c.is_active} onClick={()=>void run({action:'admin_revoke_bridge',clientId:c.id})}>لغو دسترسی</Button>},
    ]}/></Card>
    <Modal title={editing?'ویرایش سرویس مرکزی':'افزودن سرویس مرکزی'} open={open} onCancel={()=>setOpen(false)} onOk={()=>void save()} okText="ذخیره" cancelText="انصراف" confirmLoading={busy}>
      <Form form={form} layout="vertical"><Form.Item name="name" label="نام سرویس" rules={[{required:true}]}><Input/></Form.Item>
        <Form.Item name="billingMode" label="نوع حساب BoxAPI"><Select options={[{value:'enterprise',label:'سازمانی با هزینهٔ روزانه'},{value:'standard',label:'عادی با خرید ماهانه'}]}/></Form.Item>
        <Form.Item name="callbackOrigin" label="دامنهٔ بازگشت مرکزی" rules={[{required:true,type:'url'}]}><Input dir="ltr"/></Form.Item>
        <Form.Item name="apiKey" label="کلید اتصال اینستاگرام" extra="برای حفظ کلید موجود خالی بگذارید."><Input.Password autoComplete="new-password"/></Form.Item>
        <Form.Item name="walletToken" label="توکن خرید از کیف پول BoxAPI"><Input.Password autoComplete="new-password"/></Form.Item>
        <Form.Item name="signatureSecret" label="رمز امضای وب‌هوک تولیدشده در BoxAPI"><Input.Password autoComplete="new-password"/></Form.Item>
        <Form.Item name="warningDays" label="هشدار اعتبار باقی‌مانده (روز)" extra="می‌توانید چند آستانه برای هشدار کمبود اعتبار تعیین کنید."><Select mode="tags" tokenSeparators={[',','،']} options={[1,3,7,14,30].map(n=>({value:n,label:n.toLocaleString('fa-IR')}))}/></Form.Item>
        <Form.Item name="isActive" label="سرویس فعال" valuePropName="checked"><Switch/></Form.Item>
      </Form>
    </Modal>
    <Modal title="اشتراک پیج با استودیو" open={bridge} onCancel={()=>{setBridge(false);setToken('');}} footer={null}>
      <p>فقط پیج‌های انتخاب‌شدهٔ یک سازمان داخلی در اختیار استودیو قرار می‌گیرند. پیج‌های بعدی خودکار اضافه نمی‌شوند.</p>
      <Select mode="multiple" className="w-full my-3" placeholder="انتخاب پیج‌ها" options={data.accounts.map((a:any)=>({value:a.id,label:`@${a.username}`}))} value={selected} onChange={setSelected}/>
      <Button type="primary" disabled={!canEdit||!selected.length} loading={busy} onClick={async()=>{const r=await run({action:'admin_create_bridge',accountIds:selected,name:'استودیو کلام تازه'});if(r)setToken(r.token);}}>ساخت کلید محدود استودیو</Button>
      {token?<Alert className="mt-3" type="warning" message="این کلید فقط همین‌بار نمایش داده می‌شود؛ آن را در تنظیمات امن سرور استودیو ثبت کنید." description={<Input.Password value={token} readOnly dir="ltr"/>}/>:null}
    </Modal>
  </div>;
}
