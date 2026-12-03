import { extractMessageMedia } from '../supabase/functions/instagram-boxapi/messageMedia';
import type { NoteAttachment } from './noteContent';

export const isInstagramImageUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (/\.(cdninstagram\.com|fbcdn\.net)$/.test(url.hostname) || url.hostname === 'lookaside.fbsbx.com')
      && !/\.(mp4|mov|webm)(?:$|[?#])/i.test(value);
  } catch { return false; }
};

export const instagramAttachment = (message: any): NoteAttachment[] => {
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
  const kind:string = (message.message_type||raw.messageType) === 'share' ? 'image' : (message.message_type||raw.messageType);
  const extensions:Record<string,string> = { image: 'jpg', audio: 'wav', video: 'mp4', file: 'pdf' };
  return [{ name: `${(({ image: 'تصویر', video: 'ویدیو', audio: 'پیام صوتی', file: 'فایل' } as Record<string,string>)[kind] || 'رسانه')}.${extensions[kind] || 'jpg'}`,
    url, thumbnailUrl: message.attachment_thumbnail_url || (kind === 'image' ? url : null), fileType: kind === 'text' ? 'file' : kind,
    sizeBytes: message.cached_size_bytes, mimeType: message.cached_mime_type }];
};

const STORY_LABELS:Record<string,string> = {
  story_mention: 'منشن در استوری', story_reply: 'پاسخ به استوری', story_share: 'استوری به‌اشتراک‌گذاشته‌شده',
};
export const instagramStoryLabel = (kind?: string | null) => STORY_LABELS[kind || ''] || '';
