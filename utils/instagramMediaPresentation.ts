import { extractMessageMedia } from '../supabase/functions/instagram-boxapi/messageMedia';
import type { NoteAttachment } from './noteContent';
import {normalizeSharedContent} from './messageSharedContent';
export const instagramThumbnailUrl=(url?:string|null,mimeType?:string|null)=>mimeType?.startsWith('video/')||/\.(mp4|mov|webm|m4v)(?:$|[?#])/i.test(url||'')?'':url||'';

export const isDirectExternalInstagramMediaUrl = (value?: string | null): boolean => {
  if (!value) return false;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === 'https:' && (
      host === 'cdninstagram.com' || host.endsWith('.cdninstagram.com')
      || host === 'fbcdn.net' || host.endsWith('.fbcdn.net')
      || host === 'fbsbx.com' || host.endsWith('.fbsbx.com')
    );
  } catch { return false; }
};

export const resolveInstagramCachedDisplayUrl = (
  cached: { url?: string | null; status?: string },
  fallback?: string | null,
): string => {
  const cachedUrl = String(cached?.url || '').trim();
  if (cachedUrl && !isDirectExternalInstagramMediaUrl(cachedUrl)) return cachedUrl;
  const fallbackUrl = String(fallback || '').trim();
  if (fallbackUrl && !isDirectExternalInstagramMediaUrl(fallbackUrl)) return fallbackUrl;
  return '';
};

export const isInstagramImageUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (/\.(cdninstagram\.com|fbcdn\.net)$/.test(url.hostname) || url.hostname === 'lookaside.fbsbx.com')
      && !/\.(mp4|mov|webm)(?:$|[?#])/i.test(value);
  } catch { return false; }
};

export const instagramMessageText = (message:any) => {
  if(message.direction==='outbound'&&message.source_app&&message.source_app!=='instagram')return String(message.content_text||'');
  const typed=message.provider_payload?.message?.text;
  if(typeof typed==='string')return typed;
  return message.shared_media_type==='post'||message.shared_media_type==='reel'?'':String(message.content_text||'');
};

export const instagramUnavailableMessageLabel = (message:any) => {
  const payload=message.provider_payload?.message||{};
  if(payload.is_deleted || payload.is_unsent)return 'این پیام در اینستاگرام حذف شده است.';
  if(message.story_interaction_type || message.shared_media_type==='story'){
    const expiry=extractMessageMedia(message.provider_payload||{},payload).expiresAt;
    return expiry && Date.parse(expiry)<=Date.now()
      ? 'زمان نمایش این استوری در اینستاگرام پایان یافته است.'
      : 'نسخه‌ای از رسانهٔ این استوری دریافت نشده است.';
  }
  if(payload.is_unsupported)return 'این نوع پیام از طریق اتصال اینستاگرام قابل دریافت نیست.';
  return 'اینستاگرام متن یا رسانهٔ این پیام را در تاریخچه ارائه نکرده است.';
};

export const instagramStoryId=(message:any)=>extractMessageMedia(message.provider_payload||{},message.provider_payload?.message||{}).storyId;
export const instagramSharedMediaId=(message:any)=>extractMessageMedia(message.provider_payload||{},message.provider_payload?.message||{}).sharedMediaId;

export const instagramAttachment = (message: any, accountUsername=''): NoteAttachment[] => {
  const rawMedia=extractMessageMedia(message.provider_payload||{},message.provider_payload?.message||{},accountUsername);
  const shareType=message.shared_media_type||rawMedia.sharedMediaType;
  let link=rawMedia.sharedPermalink||message.shared_permalink;
  // A Graph media ID is not an Instagram story URL ID. Keep it for rules,
  // but use the author's story viewer when no real permalink was supplied.
  if(shareType==='story'&&link&&!(rawMedia.sharedPermalink&&/\/stories\//.test(rawMedia.sharedPermalink))) {
    try {const u=new URL(link);const owner=u.pathname.split('/')[2];if(owner)link=`https://www.instagram.com/stories/${encodeURIComponent(owner)}/`;}catch{/* no usable link */}
  }
  const caption=rawMedia.caption||rawMedia.title||((shareType==='post'||shareType==='reel')&&!instagramMessageText(message)?message.content_text:'');
  const shared=normalizeSharedContent({platform:'instagram',type:shareType,permalink:link,caption});
  if(shared) {
    const mediaUrl=message.attachment_url||rawMedia.attachmentUrl;
    const thumbnail=message.attachment_thumbnail_url||rawMedia.attachmentThumbnailUrl;
    return [{name:shareType==='reel'?'ریل اینستاگرام':shareType==='story'?'استوری اینستاگرام':'پست اینستاگرام',
      url:mediaUrl||shared.permalink,thumbnailUrl:thumbnail||null,fileType:'file',sharedContent:shared}];
  }
  const album = message.provider_payload?.instagram_images;
  if (Array.isArray(album) && album.length) return album.filter(item => item?.url).map((item, index) => ({ name: `تصویر ${index + 1}.jpg`, url: item.url, thumbnailUrl: item.url, fileType: 'image' }));
  const entries=message.provider_payload?.message?.attachments||message.provider_payload?.attachments;
  if(Array.isArray(entries)&&entries.length>1)return entries.slice(0,10).flatMap((entry,index)=>{
    const media=extractMessageMedia({}, {attachments:[entry]});
    if(!media.attachmentUrl)return [];
    return [{name:`پیوست ${index+1}`,url:media.attachmentUrl,thumbnailUrl:media.attachmentThumbnailUrl||(media.messageType==='image'?media.attachmentUrl:null),fileType:media.messageType==='share'?'image':media.messageType}];
  });
  const raw=extractMessageMedia(message.provider_payload||{},message.provider_payload?.message||{});
  const url = String(message.attachment_url || message.attachment_thumbnail_url || raw.attachmentUrl || raw.attachmentThumbnailUrl || '').trim();
  if (!url) return [];
  const kind:string = (message.message_type||raw.messageType) === 'share' ? (/\.(mp4|mov|webm)(?:$|[?#])/i.test(url)?'video':'image') : (message.message_type||raw.messageType);
  const extensions:Record<string,string> = { image: 'jpg', audio: 'wav', video: 'mp4', file: 'pdf' };
  return [{ name: `${(({ image: 'تصویر', video: 'ویدیو', audio: 'پیام صوتی', file: 'فایل' } as Record<string,string>)[kind] || 'رسانه')}.${extensions[kind] || 'jpg'}`,
    url, thumbnailUrl: message.attachment_thumbnail_url || (kind === 'image' ? url : null), fileType: kind === 'text' ? 'file' : kind,
    sizeBytes: message.cached_size_bytes, mimeType: message.cached_mime_type }];
};

const STORY_LABELS:Record<string,string> = {
  story_mention: 'منشن در استوری', story_reply: 'پاسخ به استوری', story_share: 'استوری به‌اشتراک‌گذاشته‌شده',
};
export const instagramStoryLabel = (kind?: string | null) => STORY_LABELS[kind || ''] || '';
