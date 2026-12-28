import {saveMessageAttachment} from '../../utils/saveMessageAttachment';
import {useEffect,useState} from 'react';
import { CopyOutlined,DownOutlined,DownloadOutlined,InstagramOutlined,ReloadOutlined } from '@ant-design/icons';
import {App,Button,Tooltip} from 'antd';
import ResilientImage from '../common/ResilientImage';
import type {NoteAttachment} from '../../utils/noteContent';
import {instagramThumbnailUrl} from '../../utils/instagramMediaPresentation';

export default function MessageSharedContentPreview({attachment,onRefresh}:{attachment:NoteAttachment;onRefresh?:()=>Promise<void>}) {
 const {message}=App.useApp();
 const shared=attachment.sharedContent!;
 const [failed,setFailed]=useState<string[]>([]),[attempt,setAttempt]=useState(0),[refreshing,setRefreshing]=useState(false);
 const [captionOpen,setCaptionOpen]=useState(false);
 const label=shared.type==='reel'?'ریل':shared.type==='story'?'استوری':'پست';
 const poster=instagramThumbnailUrl(attachment.thumbnailUrl);
 const fileUrl=/^https:\/\//i.test(attachment.url||'')&&!/^https:\/\/(?:www\.)?instagram\.com\//i.test(attachment.url||'')?attachment.url:'';
 const video=Boolean(fileUrl&&(attachment.mimeType?.startsWith('video/')||/\.(mp4|mov|webm)(?:$|[?#])/i.test(fileUrl)));
 const imageFile=Boolean(fileUrl&&!video&&(attachment.mimeType?.startsWith('image/')||attachment.fileType==='image'||/\.(jpe?g|png|webp|gif|avif)(?:$|[?#])/i.test(fileUrl)));
 const thumb=[poster,imageFile?fileUrl:''].find(url=>url&&!failed.includes(url))||'';
 useEffect(()=>setFailed([]),[poster,fileUrl]);
 const refresh=async()=>{if(refreshing)return;setRefreshing(true);try{await onRefresh?.();setAttempt(x=>x+1);setFailed([]);}catch{message.warning('دریافت دوبارهٔ رسانه انجام نشد؛ بعداً تلاش کنید.');}finally{setRefreshing(false);}};
 const copyCaption=async()=>{try{await navigator.clipboard.writeText(shared.caption||'');message.success('کپشن کپی شد.');}catch{message.error('کپی کپشن انجام نشد.');}};
 return <div className="w-full max-w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white/70 dark:border-white/10 dark:bg-white/5">
  {video?<video key={fileUrl} src={fileUrl} poster={poster||undefined} controls playsInline preload={poster?'none':'metadata'} className="aspect-video max-h-64 w-full bg-black" aria-label={`ویدیوی ${label}`} />:null}
  <a href={shared.permalink||undefined} target="_blank" rel="noopener noreferrer" className="block text-inherit" aria-label={`پیش‌نمایش ${label}`}>
   {video?null:thumb?<ResilientImage key={`${thumb}:${attempt}`} src={thumb} alt={`پیش‌نمایش ${label}`} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="aspect-video max-h-64 w-full object-contain" onError={()=>setFailed(previous=>[...previous,thumb])} />:
    <div className="flex h-24 items-center justify-center gap-2 bg-slate-100 text-sm text-slate-500 dark:bg-white/5"><InstagramOutlined />{label} اشتراک‌گذاشته‌شده</div>}
   <div className="space-y-1 p-3"><div className="font-semibold">{label} اینستاگرام</div>{shared.title?<div className="line-clamp-2 text-xs opacity-70">{shared.title}</div>:null}
    {!video&&!thumb&&shared.type==='story'?<span className="text-xs opacity-60">پیش‌نمایش استوری دریافت نشده است.</span>:null}</div>
  </a>
  {shared.caption?<div className="border-t border-slate-200/60 px-3 dark:border-white/10">
   <div className="flex items-center justify-between gap-2">
    <button type="button" className="flex min-h-11 min-w-11 items-center gap-2 text-xs" aria-expanded={captionOpen} aria-label={captionOpen?'بستن کپشن':'نمایش کپشن'} onClick={()=>setCaptionOpen(open=>!open)}><DownOutlined className={`text-[10px] transition-transform motion-reduce:transition-none ${captionOpen?'rotate-180':''}`} />کپشن</button>
    <Tooltip title="کپی کپشن"><Button type="text" className="!h-11 !w-11" icon={<CopyOutlined />} aria-label="کپی کپشن" onClick={()=>void copyCaption()} /></Tooltip>
   </div>
   {captionOpen?<div dir="auto" className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words pb-3 text-xs leading-6 [overflow-wrap:anywhere]">{shared.caption}</div>:null}
  </div>:null}
  <div className="flex items-center gap-1 border-t border-slate-200/60 px-2 dark:border-white/10">
   <Tooltip title={shared.permalink?`مشاهده ${label} در اینستاگرام`:'پیوند این محتوا دریافت نشده است'}><Button type="text" className="!h-11 !w-11" icon={<InstagramOutlined />} aria-label={`مشاهده ${label} در اینستاگرام`} disabled={!shared.permalink} href={shared.permalink||undefined} target="_blank" rel="noopener noreferrer" /></Tooltip>
   <Tooltip title="دریافت دوبارهٔ رسانه"><Button type="text" className="!h-11 !w-11" icon={<ReloadOutlined />} aria-label="دریافت دوبارهٔ رسانه" loading={refreshing} onClick={()=>void refresh()} /></Tooltip>
   <Tooltip title={fileUrl?'دانلود رسانه':'فایل رسانه در دسترس نیست'}><Button type="text" className="!h-11 !w-11" icon={<DownloadOutlined />} aria-label="دانلود رسانه" disabled={!fileUrl} href={fileUrl||undefined} onClick={event=>{event.preventDefault();event.stopPropagation();if(fileUrl) void saveMessageAttachment({...attachment,url:fileUrl});}} /></Tooltip>
  </div>
 </div>;
}
