import {useMemo} from 'react';
import type {InstagramMessage} from './useInstagramConversationMessages';

/** Preserve the opening unread snapshot while the central shared cursor is acknowledged. */
export function useInstagramUnreadMarkers(scope:string,messages:InstagramMessage[],unreadCount=0) {
 const view=useMemo(()=>({initialized:false,openingCount:unreadCount,highWater:0,ids:new Set<string>()}),[scope]);
 return useMemo(()=>{
  const inbound=messages.filter(message=>message.direction==='inbound');
  if(!view.initialized&&messages.length){
   view.openingCount=Math.max(view.openingCount,unreadCount);
   for(const message of inbound.slice(-Math.max(0,view.openingCount)))if(view.openingCount>0)view.ids.add(message.id);
   view.highWater=Math.max(0,...inbound.map(message=>Number(message.inbound_sequence)||0));view.initialized=true;
  }else if(view.initialized){
   for(const message of inbound)if(Number(message.inbound_sequence)>view.highWater)view.ids.add(message.id);
   view.highWater=Math.max(view.highWater,...inbound.map(message=>Number(message.inbound_sequence)||0));
  }
  // Keep only loaded IDs. No per-message read writes or unbounded retained history.
  const loaded=new Set(messages.map(message=>message.id));
  view.ids=new Set([...view.ids].filter(id=>loaded.has(id)));
  return new Set(view.ids);
 },[view,messages,unreadCount]);
}
