import { useEffect, useState } from 'react';
import { Button } from 'antd';
import { PaperClipOutlined } from '@ant-design/icons';
import { supabase } from '../../supabaseClient';
import MessageAttachmentGallery from './MessageAttachmentGallery';
import type { NoteAttachment } from '../../utils/noteContent';
import { appFeedback } from '../../utils/appFeedback';

export default function WhatsAppMessageAttachment({ threadId, messageId, filename, mimeType }: {
  threadId: string;
  messageId: string;
  filename: string;
  mimeType: string;
}) {
  const [loading, setLoading] = useState(false);
  const [attachment, setAttachment] = useState<NoteAttachment | null>(null);
  useEffect(() => () => { if (attachment?.url) URL.revokeObjectURL(attachment.url); }, [attachment]);
  const load = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('whatsapp-inbox', {
        body: { action: 'media', threadId, messageId },
      });
      if (error || !(data instanceof Blob)) throw error;
      const type = /^(image\/(png|jpeg|webp|gif)|video\/mp4|audio\/[\w.+-]+)$/i.test(mimeType) ? mimeType : 'application/octet-stream';
      const url = URL.createObjectURL(new Blob([data], { type }));
      setAttachment({ url, mimeType: type, name: filename || 'پیوست واتساپ' });
    } catch {
      appFeedback.error('دریافت فایل واتساپ ناموفق بود.');
    } finally {
      setLoading(false);
    }
  };
  return attachment ? <MessageAttachmentGallery attachments={[attachment]} />
    : <Button type="text" icon={<PaperClipOutlined />} loading={loading} onClick={() => void load()}>نمایش پیوست</Button>;
}
