import {useState} from 'react';
import {Image} from 'antd';
import ProfileAvatar from '../common/ProfileAvatar';

export default function InstagramConversationIdentity({username,name,photo}:{username?:string|null;name?:string|null;photo?:string|null}) {
 const [preview,setPreview]=useState(false);
 const handle=String(username||'').replace(/^@/,'');
 return <>
  <button type="button" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full" aria-label="نمایش عکس پروفایل مخاطب" disabled={!photo} onClick={()=>setPreview(true)}><ProfileAvatar size={36} src={photo} name={name||handle} /></button>
  {preview?<Image className="!hidden" src={photo||''} preview={{visible:true,onVisibleChange:setPreview}} />:null}
  <div className="min-w-0"><div className="truncate font-semibold" dir={handle?'ltr':'rtl'}>{handle?<a href={`https://www.instagram.com/${encodeURIComponent(handle)}/`} target="_blank" rel="noopener noreferrer" className="text-inherit hover:underline">@{handle}</a>:name||'کاربر اینستاگرام'}</div><div className="text-xs text-slate-400">گفتگوی اینستاگرام</div></div>
 </>;
}
