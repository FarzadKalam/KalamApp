import { useEffect,useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchSessionBootstrap } from '../utils/sessionCache';
import { supabase } from '../supabaseClient';
import { invokeInstagram,type InstagramConnectionStatus } from '../utils/instagramConnections';
export function useInstagramConnections() {
  const [identity,setIdentity]=useState<{org:string;user:string}|null>(null);
  useEffect(()=>{let alive=true;void fetchSessionBootstrap(supabase).then(s=>{if(alive && s.orgId && s.user?.id)setIdentity({org:s.orgId,user:s.user.id});});return()=>{alive=false;};},[]);
  return useQuery<InstagramConnectionStatus>({queryKey:['instagram-connections',identity?.org,identity?.user],enabled:!!identity,cacheTime:0,staleTime:15000,
    queryFn:()=>invokeInstagram({action:'connection_status'})});
}
