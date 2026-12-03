export type MessageSharedContent={platform:'instagram';type:'post'|'reel'|'story';permalink:string;title?:string};

/** Links remain links. Never turn an Instagram HTML page into a media file. */
export function normalizeSharedContent(value:any):MessageSharedContent|null {
 if(value?.platform!=='instagram'||!['post','reel','story'].includes(value?.type))return null;
 if(!String(value.permalink||'').trim())return {platform:'instagram',type:value.type,permalink:'',title:String(value.title||'').slice(0,300)};
 try {
  const url=new URL(String(value.permalink||''));
  if(!['instagram.com','www.instagram.com'].includes(url.hostname)||!['http:','https:'].includes(url.protocol)||url.username||url.password)return null;
  if(!/^\/(?:p|reel|reels)\/[\w-]+\/?$/.test(url.pathname)&&!/^\/stories\/[\w.]+(?:\/\d+)?\/?$/.test(url.pathname))return null;
  return {platform:'instagram',type:value.type,permalink:'https://www.instagram.com'+url.pathname,title:String(value.title||'').slice(0,300)};
 }catch{return null;}
}
