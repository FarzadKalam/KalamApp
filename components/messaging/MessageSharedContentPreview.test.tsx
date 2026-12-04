import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {App} from 'antd';
import {instagramAttachment,instagramThumbnailUrl,instagramMessageText,instagramUnavailableMessageLabel} from '../../utils/instagramMediaPresentation';
import {parseNoteContent,serializeNoteContent} from '../../utils/noteContent';
import {dedupeAttachments} from '../../utils/messageAttachments';
import MessageAttachmentGallery from './MessageAttachmentGallery';
afterEach(cleanup);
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
  expect(screen.getByRole('button',{name:'دانلود رسانه'})).toBeDisabled();
  expect(screen.getByRole('button',{name:'دریافت دوبارهٔ رسانه'})).toBeVisible();
 });
 it('keeps the full caption inside the media card through forwarding and copies it separately',async()=>{
  const writeText=vi.fn().mockResolvedValue(undefined);Object.defineProperty(navigator,'clipboard',{value:{writeText},configurable:true});
  const source={shared_media_type:'reel',shared_permalink:'https://www.instagram.com/reel/Example/',content_text:'بند اول\n\nبند دوم',provider_payload:{message:{attachments:[{type:'ig_reel',payload:{caption:'بند اول\n\nبند دوم'}}]}}};
  expect(instagramMessageText(source)).toBe('');
  const attachments=parseNoteContent(serializeNoteContent('',instagramAttachment(source))).attachments;
  expect(attachments[0].sharedContent?.caption).toBe('بند اول\n\nبند دوم');
  render(<App><MessageAttachmentGallery attachments={attachments} /></App>);
  expect(screen.getByRole('button',{name:'نمایش کپشن'})).toHaveAttribute('aria-expanded','false');
  fireEvent.click(screen.getByRole('button',{name:'نمایش کپشن'}));expect(screen.getByText(/بند اول/)).toHaveClass('whitespace-pre-wrap');
  fireEvent.click(screen.getByRole('button',{name:'کپی کپشن'}));await waitFor(()=>expect(writeText).toHaveBeenCalledWith('بند اول\n\nبند دوم'));
 });
 it('keeps typed story replies separate and explains missing content without inventing expiration',()=>{
  expect(instagramMessageText({content_text:'caption',shared_media_type:'reel',provider_payload:{message:{text:'پاسخ خودم'}}})).toBe('پاسخ خودم');
  expect(instagramUnavailableMessageLabel({metadata:{historical:true}})).toContain('ارائه نکرده');
  expect(instagramUnavailableMessageLabel({shared_media_type:'story'})).toBe('نسخه‌ای از رسانهٔ این استوری دریافت نشده است.');
 });
 it('previews the downloadable image when the provider sent no poster',()=>{
  render(<MessageAttachmentGallery attachments={[{name:'استوری',url:'https://files.example/story',mimeType:'image/jpeg',fileType:'image',sharedContent:{platform:'instagram',type:'story',permalink:''}}]} />);
  expect(screen.getByRole('img',{name:'پیش‌نمایش استوری'})).toHaveAttribute('src','https://files.example/story');
  expect(screen.getByRole('link',{name:'دانلود رسانه'})).toBeVisible();
 });
});
