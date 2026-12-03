export type InstagramAttachment = { name?: string; url?: string; mimeType?: string | null; sizeBytes?: number | null; fileType?: string | null };
export function instagramAttachmentKind(file: InstagramAttachment): 'image' | 'audio' | 'video' | 'file' {
  const extension = String(file.name || file.url || '').split('?')[0].split('.').pop()?.toLowerCase() || '';
  const mime = String(file.mimeType || '').toLowerCase().split(';')[0];
  if (['image/jpeg','image/png'].includes(mime) || (!mime && ['jpg','jpeg','png'].includes(extension))) return 'image';
  if ((mime.startsWith('audio/') || ['audio','voice'].includes(String(file.fileType))) && ['aac','m4a','wav','mp4'].includes(extension)) return 'audio';
  if (['mp4','ogg','avi','mov','webm'].includes(extension) && !mime.startsWith('audio/')) return 'video';
  if (mime === 'application/pdf' || extension === 'pdf') return 'file';
  throw new Error('اینستاگرام این فرمت را پشتیبانی نمی‌کند؛ تصویر PNG یا JPEG، صوت AAC/M4A/WAV/MP4، ویدیو MP4/OGG/AVI/MOV/WEBM یا PDF انتخاب کنید.');
}
export function validateInstagramAttachment(file: InstagramAttachment, imageOnly = false) {
  const kind = instagramAttachmentKind(file);
  if (imageOnly && kind !== 'image') throw new Error('برای تصویر کارت، فایل PNG یا JPEG انتخاب کنید.');
  const limit = (kind === 'image' ? 8 : 25) * 1024 * 1024;
  if (Number(file.sizeBytes || 0) > limit) throw new Error(kind === 'image' ? 'حجم تصویر باید حداکثر ۸ مگابایت باشد.' : 'حجم فایل باید حداکثر ۲۵ مگابایت باشد.');
  if (file.url) {
    const url = new URL(file.url);
    if (url.protocol !== 'https:' || url.username || url.password || ['localhost','127.0.0.1','::1'].includes(url.hostname)) throw new Error('نشانی فایل باید HTTPS و قابل دسترسی باشد.');
  }
  return kind;
}
/** Preserve the author's order; only adjacent images are combined into an album. */
export function instagramMediaOperations(attachments: InstagramAttachment[]) {
  if (!Array.isArray(attachments) || attachments.length > 10) throw new Error('در هر پاسخ حداکثر ۱۰ پیوست انتخاب کنید.');
  const result: Array<{ operation: 'send_image' | 'send_attachment'; body: Record<string, any> }> = [];
  for (const attachment of attachments) {
    if (!attachment.url) throw new Error('نشانی پیوست مشخص نیست.');
    const kind = validateInstagramAttachment(attachment);
    const last = result[result.length - 1];
    if (kind === 'image') {
      if (last?.operation === 'send_image') last.body.images.push({ url: attachment.url });
      else result.push({ operation: 'send_image', body: { images: [{ url: attachment.url }] } });
    } else result.push({ operation: 'send_attachment', body: { attachment_type: kind, url: attachment.url } });
  }
  return result;
}
