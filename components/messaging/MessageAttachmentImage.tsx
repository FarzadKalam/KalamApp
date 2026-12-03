import React, { useEffect, useState } from 'react';
import type { NoteAttachment } from '../../utils/noteContent';
import { getMessageAttachmentPreviewUrl } from '../../utils/messageAttachmentPreview';
import FileExtensionTile from '../files/FileExtensionTile';
import ResilientImage from '../common/ResilientImage';

const MessageAttachmentImage: React.FC<{ attachment: NoteAttachment; expanded?: boolean; className?: string }> = ({ attachment, expanded = false, className }) => {
  const url = getMessageAttachmentPreviewUrl(attachment, expanded);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  useEffect(() => setFailedUrl(null), [url]);
  return url && failedUrl !== url ? (
    <ResilientImage src={url} allowOriginalFallback={Number(attachment.sizeBytes) > 0 && Number(attachment.sizeBytes) <= 512 * 1024} alt={attachment.name} loading="lazy" decoding="async" referrerPolicy="no-referrer" className={className} onError={() => setFailedUrl(url)} />
  ) : <div className="flex h-full min-h-12 w-full items-center justify-center"><FileExtensionTile fileName={attachment.name} url={attachment.url} mimeType={attachment.mimeType} compact={!expanded} /></div>;
};

export default MessageAttachmentImage;
