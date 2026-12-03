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
  const url = String(message.attachment_url || message.attachment_thumbnail_url || '').trim();
  if (!url) return [];
  const kind = message.message_type === 'share' ? 'image' : message.message_type;
  const extensions = { image: 'jpg', audio: 'wav', video: 'mp4', file: 'pdf' };
  return [{ name: `${({ image: 'تصویر', video: 'ویدیو', audio: 'پیام صوتی', file: 'فایل' }[kind] || 'رسانه')}.${extensions[kind] || 'jpg'}`,
    url, thumbnailUrl: message.attachment_thumbnail_url || (kind === 'image' ? url : null), fileType: kind === 'text' ? 'file' : kind,
    sizeBytes: message.cached_size_bytes, mimeType: message.cached_mime_type }];
};

export const instagramStoryLabel = (kind?: string | null) => ({
  story_mention: 'منشن در استوری', story_reply: 'پاسخ به استوری', story_share: 'استوری به‌اشتراک‌گذاشته‌شده',
}[kind || ''] || '');
