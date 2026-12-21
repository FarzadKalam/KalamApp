import {fetchCurrentUserRoleContext} from '../../utils/permissions';
const InstagramPageAccessModal=lazy(()=>import('../instagram/InstagramPageAccessModal'));
import {lazy,Suspense,useEffect,useState} from 'react';
import { Alert,Button,Empty,InputNumber,Modal,Space,Statistic,Table,Tag } from 'antd';
import { LinkOutlined,ReloadOutlined } from '@ant-design/icons';
import { useInstagramConnections } from '../../hooks/useInstagramConnections';
import { invokeInstagram } from '../../utils/instagramConnections';
import { supabase } from '../../supabaseClient';
import { invokeSaasPayment } from '../../utils/saasPayment';
import { appFeedback } from '../../utils/appFeedback';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
export default function ManagedInstagramConnectionsSection() {
  const query=useInstagramConnections(),capacity=query.data?.capacity;
  const [accessAccount,setAccessAccount]=useState<any>(null),[canManageAccess,setCanManageAccess]=useState(false);
  useEffect(()=>{void fetchCurrentUserRoleContext(supabase).then(role=>{const p=role?.permissions||{};const settings=p.__settings_tabs;setCanManageAccess(p.__saas_admin?.edit===true||(settings?.view===true&&settings?.edit===true&&settings.fields?.connections!==false));});},[]);
  const [busy,setBusy]=useState(false),[purchase,setPurchase]=useState(false),[quantity,setQuantity]=useState(1);
  const [sessionId,setSessionId]=useState(()=>new URLSearchParams(window.location.search).get('instagram_session')||'');
  const [item,setItem]=useState<any>(null);
  const [connectUrl,setConnectUrl]=useState('');
  const fail=(error:unknown)=>appFeedback.error(toFaErrorMessage(error,'عملیات اتصال ناموفق بود.'));
  useEffect(()=>{
    if(!purchase)return;
    let alive=true;setItem(null);
    void supabase.rpc('get_current_saas_store_catalog').then(({data,error})=>{
      if(!alive)return;if(error){fail(error);return;}
      const rows=Array.isArray(data)?data:[];
      setItem(rows.find((row:any)=>capacity?.enabled?row.item_kind==='quota'&&row.entitlement_code==='instagram_accounts':row.entitlement_code==='bundle:instagram_business'));
    });return()=>{alive=false;};
  },[purchase,capacity?.enabled]);
  const finish=async()=>{
    if(!sessionId)return;setBusy(true);
    try{await invokeInstagram({action:'finish_connection',sessionId});setSessionId('');setConnectUrl('');const url=new URL(window.location.href);url.searchParams.delete('instagram_session');window.history.replaceState(null,'',url);await query.refetch();appFeedback.success('پیج اینستاگرام متصل شد.');}
    catch(error){fail(error);}finally{setBusy(false);}
  };
  useEffect(()=>{if(sessionId)void finish();},[]);
  const connect=async(reconnectAccountId?:string)=>{
    setBusy(true);
    try{
      setConnectUrl('');setSessionId('');
      const result=await invokeInstagram({action:'begin_connection',reconnectAccountId});
      setSessionId(result.sessionId);setConnectUrl(result.connectUrl);
      await query.refetch();
    }catch(error){fail(error);}finally{setBusy(false);}
  };

  const cancel=async(id:string)=>{
    setBusy(true);
    try{
      await invokeInstagram({action:'begin_connection',cancelSessionId:id});
      if(sessionId===id){
        setSessionId('');setConnectUrl('');
        const url=new URL(window.location.href);url.searchParams.delete('instagram_session');window.history.replaceState(null,'',url);
      }
      await query.refetch();appFeedback.success('درخواست اتصال لغو شد.');
    }catch(error){fail(error);}finally{setBusy(false);}
  };
  const checkout=async()=>{
    if(!item)return;setBusy(true);
    try{
      const data=await invokeSaasPayment({action:'create_saas_account_order',items:[{code:item.code,quantity:capacity?.enabled?quantity:1}],return_origin:window.location.origin});
      if(!data?.success||!data.payment_url)throw new Error(data?.message||'پرداخت آماده نشد.');
      window.location.href=data.payment_url;
    }catch(error){fail(error);}finally{setBusy(false);}
  };
  return <div className="space-y-4" aria-busy={query.isFetching||busy}>
    <Alert showIcon type="info" message="اتصال پیج‌های اینستاگرام" description="از همین‌جا پیج خود را با ورود رسمی اینستاگرام متصل کنید. کلید و تنظیمات سرویس را تازه سیستم مدیریت می‌کند."/>
    {query.error?<Alert showIcon type="error" message={toFaErrorMessage(query.error,'وضعیت اتصال دریافت نشد.')} action={<Button onClick={()=>void query.refetch()}>تلاش دوباره</Button>}/>:null}
    <div className="flex flex-wrap gap-6"><Statistic title="ظرفیت کل" value={capacity?.unlimited?'نامحدود':capacity?.total||0}/><Statistic title="پیج متصل" value={capacity?.used||0}/><Statistic title="در حال اتصال" value={capacity?.reserved||0}/><Statistic title="ظرفیت آزاد" value={capacity?.unlimited?'نامحدود':capacity?.available||0}/></div>
    {capacity?.readonly?<Alert type="warning" message="برای ادامهٔ ارسال و اتصال، اشتراک را تمدید کنید."/>:null}
    {query.data&&!query.data.serviceReady?<Alert type="warning" message="سرویس مرکزی هنوز آماده نیست؛ با مدیر سامانه هماهنگ کنید."/>:null}
    {busy && !purchase ? <Alert type="info" showIcon message="در حال آماده‌سازی اتصال…" description="این صفحه را باز نگه دارید؛ پس از آماده‌شدن، دکمهٔ ورود به اینستاگرام نمایش داده می‌شود."/> : null}
    {connectUrl ? <Alert type="success" showIcon message="اتصال آماده است" description={<div className="space-y-2"><p>برای تمدید، با همان پیج قبلی وارد شوید. سپس «بررسی نتیجهٔ اتصال» را بزنید.</p><Button type="primary" href={connectUrl} target="_blank" rel="noopener noreferrer">ادامهٔ ورود به اینستاگرام</Button></div>}/> : null}
    <Space wrap>
      <Button icon={<ReloadOutlined/>} loading={query.isFetching} onClick={()=>void query.refetch()}>به‌روزرسانی</Button>
      <Button type="primary" icon={<LinkOutlined/>} loading={busy} disabled={!query.data?.serviceReady||!capacity?.enabled||capacity?.readonly||(!capacity?.unlimited&&!capacity?.available&&!capacity?.reserved)} onClick={()=>void connect()}>اتصال پیج</Button>
      {!capacity?.unlimited?<Button onClick={()=>setPurchase(true)}>{capacity?.enabled?'خرید پیج بیشتر':'فعال‌سازی اینستاگرام'}</Button>:null}
      {sessionId?<Button loading={busy} onClick={()=>void finish()}>بررسی نتیجهٔ اتصال</Button>:null}
    </Space>
    {query.data?.pending?.filter(p=>Date.parse(p.expires_at)>Date.now()).map(p=>{
      const page=query.data?.accounts.find(a=>a.id===p.account_id);
      return <Alert key={p.id} type="warning" showIcon
        message={page?`اتصال مجدد @${page.username} در انتظار تکمیل است`:'اتصال پیج جدید در انتظار تکمیل است'}
        action={<Button size="small" disabled={busy} onClick={()=>void cancel(p.id)}>لغو درخواست</Button>}/>;
    })}
    <Table scroll={{x:540}} rowKey="id" size="small" dataSource={query.data?.accounts||[]} pagination={{pageSize:10}} locale={{emptyText:<Empty description="هنوز پیجی متصل نشده است."/>}} columns={[
      {title:'پیج',render:(_:unknown,a:any)=><span dir="ltr">@{a.username}</span>},
      ...(canManageAccess?[{title:'دسترسی',render:(_:unknown,a:any)=><Button type="text" onClick={()=>setAccessAccount(a)}>دسترسی پیج</Button>}]:[]),
      {title:'وضعیت',render:(_:unknown,a:any)=>{
        if(!a.is_active)return <Tag>غیرفعال</Tag>;
        const expired=a.expires_at && Date.parse(a.expires_at)<=Date.now();
        return <Space wrap>
          {expired?<Tag color="red">اعتبار تمام شده</Tag>:<Tag color="green">متصل</Tag>}
          {canManageAccess && <Button size="small" type={expired?'primary':'link'} icon={<ReloadOutlined/>}
            disabled={!query.data?.serviceReady||!capacity?.enabled||capacity?.readonly||busy}
            onClick={()=>void connect(a.id)}>اتصال مجدد</Button>}
        </Space>;
      }},
      {title:'اعتبار اتصال',render:(_:unknown,a:any)=>a.expires_at?new Date(a.expires_at).toLocaleDateString('fa-IR'):'همراه اعتبار اشتراک'},
    ]}/>
    {accessAccount?<Suspense fallback={null}><InstagramPageAccessModal account={accessAccount} onClose={()=>setAccessAccount(null)} /></Suspense>:null}
    <Modal title={capacity?.enabled?'خرید پیج بیشتر':'فعال‌سازی اینستاگرام'} open={purchase} onCancel={()=>setPurchase(false)} onOk={()=>void checkout()} okText="ادامه و پرداخت" cancelText="انصراف" confirmLoading={busy} okButtonProps={{disabled:!item}}>
      {item?<div className="space-y-3"><p>{item.title}</p>{capacity?.enabled?<label className="flex items-center gap-3">تعداد پیج<InputNumber min={1} max={1000} value={quantity} onChange={value=>setQuantity(value||1)}/></label>:<p>شامل پنل اینستاگرام و اتصال اولین پیج است.</p>}<p>{(Number(item.price_irt)*(capacity?.enabled?quantity:1)).toLocaleString('fa-IR')} تومان برای دورهٔ ماهانه</p></div>:<Alert type="info" message="در حال دریافت تعرفه؛ اگر موردی نمایش داده نشد با مدیر فروش هماهنگ کنید."/>}
    </Modal>
  </div>;
}
