import {fireEvent,render,screen} from '@testing-library/react';
import {describe,expect,it} from 'vitest';
import {instagramAttachment,instagramThumbnailUrl} from '../../utils/instagramMediaPresentation';
import {parseNoteContent,serializeNoteContent} from '../../utils/noteContent';
import {dedupeAttachments} from '../../utils/messageAttachments';
import MessageAttachmentGallery from './MessageAttachmentGallery';
describe('shared Instagram content in the common gallery',()=>{
 it('never downloads a video as a thumbnail, including opaque CDN links with a known MIME',()=>{
  expect(instagramThumbnailUrl('https://scontent.cdninstagram.com/clip.mp4')).toBe('');
  expect(instagramThumbnailUrl('https://lookaside.fbsbx.com/asset','video/mp4')).toBe('');
 });
 it('preserves a reel link and its cover through serialization and internal message normalization',()=>{
  const source={message_type:'share',shared_media_type:'reel',provider_payload:{message:{attachments:[{type:'ig_reel',payload:{url:'https://www.instagram.com/reel/AbCd_12/?igsh=tracking',title:'کپشن ریل',thumbnail_url:'https://scontent.cdninstagram.com/cover.jpg'}}]}}};
  const attachments=dedupeAttachments(parseNoteContent(serializeNoteContent('پیام',instagramAttachment(source))).attachments);
  expect(attachments).toHaveLength(1);expect(attachments[0].sharedContent?.permalink).toBe('https://www.instagram.com/reel/AbCd_12/');
  render(<MessageAttachmentGallery attachments={attachments} />);
  expect(screen.getByRole('link',{name:'مشاهده ریل در اینستاگرام'})).toHaveAttribute('href','https://www.instagram.com/reel/AbCd_12/');
  fireEvent.error(screen.getByRole('img',{name:'پیش‌نمایش ریل'}));
  expect(screen.getByText('ریل اشتراک‌گذاشته‌شده')).toBeVisible();
  expect(screen.getByRole('link',{name:'مشاهده ریل در اینستاگرام'})).toBeVisible();
 });
 it('does not mistake a Graph story identifier for a browser story URL',()=>{
  const attachments=instagramAttachment({message_type:'share',shared_media_type:'story',shared_permalink:'https://www.instagram.com/stories/page/17900000000000000/',provider_payload:{message:{reply_to:{story:{id:'17900000000000000',url:'https://lookaside.fbsbx.com/asset'}}}}});
  expect(attachments[0].sharedContent?.permalink).toBe('https://www.instagram.com/stories/page/');
 });
 it('still identifies a shared post when Instagram supplied neither a file nor a usable link',()=>{
  const attachments=dedupeAttachments(instagramAttachment({message_type:'share',shared_media_type:'post'}));
  render(<MessageAttachmentGallery attachments={attachments} />);
  expect(screen.getByText('پست اینستاگرام')).toBeVisible();
  expect(screen.getByText('پیوند این محتوا در پیام دریافت نشده است.')).toBeVisible();
 });
});
