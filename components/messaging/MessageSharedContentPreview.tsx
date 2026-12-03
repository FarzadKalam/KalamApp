import {useState} from 'react';
import { ExportOutlined,InstagramOutlined,ReloadOutlined } from '@ant-design/icons';
import {Button} from 'antd';
import ResilientImage from '../common/ResilientImage';
import type {NoteAttachment} from '../../utils/noteContent';
import {instagramThumbnailUrl} from '../../utils/instagramMediaPresentation';

export default function MessageSharedContentPreview({attachment}:{attachment:NoteAttachment}) {
 const shared=attachment.sharedContent!;
 const [failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
 const label=shared.type==='reel'?'ریل':shared.type==='story'?'استوری':'پست';
 const thumb=instagramThumbnailUrl(attachment.thumbnailUrl);
 const fileUrl=/^https:\/\//i.test(attachment.url||'')?attachment.url:'';
 return <div className="w-full max-w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white/70 dark:border-white/10 dark:bg-white/5">
  <a href={shared.permalink||undefined} target="_blank" rel="noopener noreferrer" className="block text-inherit" aria-label={shared.permalink?`مشاهده ${label} در اینستاگرام`:label}>
   {thumb&&!failed?<ResilientImage key={attempt} src={thumb} alt={`پیش‌نمایش ${label}`} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="max-h-64 w-full object-cover" onError={()=>setFailed(true)} />:
    <div className="flex h-24 items-center justify-center gap-2 bg-slate-100 text-sm text-slate-500 dark:bg-white/5"><InstagramOutlined />{label} اشتراک‌گذاشته‌شده</div>}
   <div className="space-y-1 p-3"><div className="font-semibold">{label} اینستاگرام</div>{shared.title?<div className="line-clamp-2 text-xs opacity-70">{shared.title}</div>:null}
    {shared.permalink?<span className="inline-flex items-center gap-1 text-xs text-[rgb(var(--brand-600-rgb))] dark:text-[rgb(var(--brand-300-rgb))]"><ExportOutlined />مشاهده در اینستاگرام</span>:<span className="text-xs opacity-60">پیوند این محتوا در پیام دریافت نشده است.</span>}</div>
  </a>
  {failed&&thumb?<Button size="small" type="text" icon={<ReloadOutlined />} onClick={()=>{setAttempt(x=>x+1);setFailed(false);}}>دریافت دوبارهٔ پیش‌نمایش</Button>:null}
  {fileUrl&&fileUrl!==shared.permalink?<Button type="link" size="small" href={fileUrl} target="_blank" rel="noopener noreferrer">باز کردن فایل رسانه</Button>:null}
 </div>;
}
