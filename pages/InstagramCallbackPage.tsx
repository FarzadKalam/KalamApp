import React,{useEffect,useState} from 'react';
import { Button,Result,Spin } from 'antd';
import { supabasePublic } from '../supabaseClient';
export default function InstagramCallbackPage() {
  const [error,setError]=useState('');
  const [destination,setDestination]=useState('');
  useEffect(()=>{let active=true;void(async()=>{
    try{
      const sessionId=new URLSearchParams(window.location.search).get('id')||'';
      const {data,error}=await supabasePublic.functions.invoke('instagram-boxapi',{body:{action:'callback_destination',sessionId}});
      if(error || !data?.success)throw new Error(data?.message||'نتیجهٔ اتصال قابل بررسی نیست. به بخش اتصالات سازمان برگردید.');
      if(!active)return;
      setDestination(data.returnUrl);window.location.replace(data.returnUrl);
    }catch(e){if(active)setError(e instanceof Error?e.message:'بررسی اتصال ناموفق بود.');}
  })();return()=>{active=false;};},[]);
  return <main dir="rtl" className="flex min-h-screen items-center justify-center p-5"><Result icon={error?undefined:<Spin size="large"/>} status={error?'warning':undefined} title={error?'بررسی اتصال اینستاگرام':'در حال بازگشت به سازمان شما…'} subTitle={error||'نتیجهٔ ورود در محیط امن سازمان بررسی می‌شود.'} extra={destination?<Button href={destination}>بازگشت به اتصالات</Button>:null}/></main>;
}
