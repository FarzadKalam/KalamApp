import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {App,ConfigProvider} from 'antd';
import TimelineEventCard from '../../components/messaging/TimelineEventCard';
import InstagramConversationIdentity from '../../components/instagram/InstagramConversationIdentity';
import '../../components/instagram/instagramInbox.css';

const caption='بند اول کپشن\n\nبند دوم با فاصله‌گذاری درست';
function Fixture(){
 const [loaded,setLoaded]=useState(false),[older,setOlder]=useState(false),[refreshes,setRefreshes]=useState(0);
 return <App><main className="instagram-inbox mx-auto max-w-2xl p-2" dir="rtl">
  <div className="flex items-center gap-2"><InstagramConversationIdentity username="example.user" name="مخاطب" photo="/instagram-test/profile.svg" /></div>
  <button id="load" onClick={()=>setTimeout(()=>setLoaded(true),100)}>دریافت گفتگو</button><output id="refresh-count">{refreshes}</output>
  <div id="viewport" className="instagram-message-viewport" style={{height:360,overflowY:'auto',border:'1px solid #ccc'}}><div className="space-y-3 p-2">
   {loaded?<><button id="older" onClick={()=>setOlder(true)}>پیام‌های قدیمی‌تر</button>
   {Array.from({length:older?70:50},(_,index)=><div key={index-(older?20:0)} style={{height:40}}>پیام {index-(older?20:0)}</div>)}
   <TimelineEventCard item={{id:'story',conversationKey:'a',kind:'instagram',direction:'inbound',author:'مخاطب',time:'۱۲:۰۰',text:'متن پاسخ واقعی',copyText:'متن پاسخ واقعی',textPrefix:'پاسخ به استوری:',attachmentsBeforeText:true,attachments:[{name:'استوری',kind:'file',url:'https://files.example.test/story.jpg',thumbnailUrl:'/instagram-test/profile.svg',sharedContent:{platform:'instagram',type:'story',permalink:'https://www.instagram.com/stories/page/'}}]}} unread canLike={false} activeConversation={{channel:'instagram',avatarText:'م',tone:'',actions:[]}} />
   <TimelineEventCard item={{id:'reel',conversationKey:'a',kind:'instagram',direction:'inbound',author:'مخاطب',time:'۱۲:۰۱',text:'',copyText:'',attachments:[{name:'ریل',kind:'file',url:'https://www.instagram.com/reel/example/',thumbnailUrl:'/instagram-test/profile.svg',sharedContent:{platform:'instagram',type:'reel',permalink:'https://www.instagram.com/reel/example/',caption}}]}} onRefreshMedia={async()=>{setRefreshes(n=>n+1);}} canLike={false} activeConversation={{channel:'instagram',avatarText:'م',tone:'',actions:[]}} />
   <div id="latest" style={{height:32}}>آخرین پیام گفتگو</div></>:<span>در حال دریافت…</span>}
  </div></div>
 </main></App>;
}
createRoot(document.getElementById('root')!).render(<ConfigProvider direction="rtl"><Fixture /></ConfigProvider>);
