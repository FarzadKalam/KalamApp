import {App} from 'antd';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {describe,it,expect,vi} from 'vitest';
import TimelineEventCard from '../messaging/TimelineEventCard';
import InstagramConversationIdentity from './InstagramConversationIdentity';

describe('Instagram timeline presentation uses the shared message card',()=>{
 it('shows story media before the reply, keeps the unread dot and copies only the actual reply',async()=>{
  const writeText=vi.fn().mockResolvedValue(undefined);Object.defineProperty(navigator,'clipboard',{value:{writeText},configurable:true});
  render(<App><TimelineEventCard item={{id:'reply',conversationKey:'conversation',kind:'instagram',direction:'inbound',author:'مخاطب',time:'۱۲:۰۰',text:'متن واقعی پاسخ',copyText:'متن واقعی پاسخ',textPrefix:'پاسخ به استوری:',attachmentsBeforeText:true,
    attachments:[{name:'استوری',kind:'file',url:'https://www.instagram.com/stories/page/',sharedContent:{platform:'instagram',type:'story',permalink:'https://www.instagram.com/stories/page/'}}]}}
    unread activeConversation={{channel:'instagram',avatarText:'م',tone:'',actions:[]}} canLike={false} /></App>);
  const media=screen.getByText('استوری اینستاگرام'),reply=screen.getByText('متن واقعی پاسخ');
  expect(media.compareDocumentPosition(reply)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByTitle('پیام خوانده نشده')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'کپی متن'}));await waitFor(()=>expect(writeText).toHaveBeenCalledWith('متن واقعی پاسخ'));
 });
 it('links the exact username and leaves an absent profile picture as a disabled preview',()=>{
  render(<InstagramConversationIdentity username="@example.user" name="مخاطب" />);
  expect(screen.getByRole('link',{name:'@example.user'})).toHaveAttribute('href','https://www.instagram.com/example.user/');
  expect(screen.getByRole('button',{name:'نمایش عکس پروفایل مخاطب'})).toBeDisabled();
 });
});
