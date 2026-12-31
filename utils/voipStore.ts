import { useSyncExternalStore } from 'react';
import { FunctionsFetchError } from '@supabase/supabase-js';
import {
  Invitation,
  Inviter,
  Registerer,
  RegistererState,
  Session,
  SessionState,
  URI,
  UserAgent,
} from 'sip.js';
import { supabase } from '../supabaseClient';
import {createVoipRegistrationWait,getSipRegistrationError} from './voipRegistration';
import {mayFallbackToVoipGateway} from '../supabase/functions/_shared/voip-route-strategy';
import {resolveVoipContact} from './voipContactContext';
import {searchVoipOperatorDirectory} from './voipDirectory';
import {listVoipAudioOutputs,setVoipAudioOutput} from './voipAudioOutput';
import {prepareVoipRingbackTone,startVoipRingbackTone,stopVoipRingbackTone,disposeVoipRingbackTone} from './voipRingbackTone';
import {acquireVoipTabOwnership} from './voipTabOwnership';
import {getSelectedOrganizationId} from './organizationContext';
import {isVoipMonitorTarget} from './voipMonitorTarget';

export type WebPhoneRegistrationStatus =
  | 'disabled'
  | 'idle'
  | 'connecting'
  | 'registered'
  | 'error';

import { nativeAlerts, requestCallAudio, setNativeIncomingCall } from './nativeAlertActions';

export type WebPhoneCallDirection = 'incoming' | 'outgoing';

export type WebPhoneMatchedContact = {
  moduleId: string;
  recordId: string;
  title: string;
  avatarUrl?:string|null;
};

export type WebPhoneCallSnapshot = {
  callId: string;
  direction: WebPhoneCallDirection;
  state: 'ringing' | 'connecting' | 'active';
  remoteNumber: string;
  remoteDisplayName: string;
  avatarUrl?:string|null;
  startedAtMs: number;
  answeredAtMs: number | null;
  muted: boolean;
  held: boolean;
  matchedContact: WebPhoneMatchedContact | null;
  contextModuleId?: string | null;
  contextRecordId?: string | null;
};

export type WebPhoneSessionConfig = {
  route?: 'direct'|'gateway';
  strategy?: 'auto'|'direct'|'gateway';
  retryAfterMs?: number;
  enabled: boolean;
  reason?: string | null;
  message?: string | null;
  dialMode?: string;
  provider?: string;
  wssUrl?: string;
  sipDomain?: string;
  iceServers?: RTCIceServer[];
  endpoint?: {
    extension: string;
    displayName: string;
    pjsipId: string;
    authUsername?: string;
    sipUri: string;
    sipSecret: string;
    transport: string;
  };
};

export type VoipWebPhoneSnapshot = {
  available: boolean;
  status: WebPhoneRegistrationStatus;
  errorMessage: string | null;
  panelOpen: boolean;
  extension: string | null;
  displayName: string | null;
  provider: string | null;
  activeCall: WebPhoneCallSnapshot | null;
};

const listeners = new Set<() => void>();
let snapshot: VoipWebPhoneSnapshot = {
  available: false,
  status: 'idle',
  errorMessage: null,
  panelOpen: false,
  extension: null,
  displayName: null,
  provider: null,
  activeCall: null,
};

let userAgent: UserAgent | null = null;
let registerer: Registerer | null = null;
let activeSession: Session | null = null;
let currentConfig: WebPhoneSessionConfig | null = null;
let remoteAudioElement: HTMLAudioElement | null = null;
let connectPromise: Promise<boolean> | null = null;
let connectionGeneration=0;
let bridgeHeartbeat:ReturnType<typeof setInterval>|null=null;
let releaseTabOwnership:(()=>void)|null=null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectPending = false;
let reconnectAttempts = 0;

const resetVoipReconnect = () => {
  if (reconnectTimer !== null) clearTimeout(reconnectTimer);
  reconnectTimer = null;
  reconnectPending = false;
  reconnectAttempts = 0;
  if (typeof window !== 'undefined') window.removeEventListener('online', handleVoipNetworkOnline);
};

const scheduleVoipReconnect = () => {
  if (typeof window !== 'undefined') window.addEventListener('online', handleVoipNetworkOnline);
  if (reconnectAttempts >= 5) return;
  reconnectPending = true;
  if (activeSession || reconnectTimer !== null) return;

  const delay = Math.min(2_000 * 2 ** reconnectAttempts, 30_000);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (activeSession) return;
    reconnectPending = false;
    reconnectAttempts++;
    void connectVoipWebPhone();
  }, delay);
};

function handleVoipNetworkOnline() {
  reconnectAttempts = 0;
  scheduleVoipReconnect();
}

const emit = () => {
  listeners.forEach((listener) => listener());
};

const updateSnapshot = (patch: Partial<VoipWebPhoneSnapshot>) => {
  const previous = snapshot.activeCall;
  snapshot = { ...snapshot, ...patch };
  const current = snapshot.activeCall;
  if (current?.direction === 'incoming' && current.state === 'ringing') {
    if (
      previous?.callId !== current.callId
      || previous.remoteDisplayName !== current.remoteDisplayName
      || previous.avatarUrl !== current.avatarUrl
    ) setNativeIncomingCall(current);
  } else if (previous?.direction === 'incoming' && previous.state === 'ringing') setNativeIncomingCall(null);
  emit();
};

const ensureRemoteAudioElement = () => {
  if (typeof document === 'undefined') return null;
  if (!remoteAudioElement) {
    remoteAudioElement = document.createElement('audio');
    remoteAudioElement.autoplay = true;
    remoteAudioElement.setAttribute('playsinline', 'true');
    remoteAudioElement.style.display = 'none';
    document.body.appendChild(remoteAudioElement);
  }
  return remoteAudioElement;
};

let clearRemoteAudio: (() => void) | null = null;
const detachRemoteAudio = () => {
  clearRemoteAudio?.();
  clearRemoteAudio = null;
  if (remoteAudioElement) remoteAudioElement.srcObject = null;
};

const attachRemoteAudio = (session: Session) => {
  const sdh: any = session.sessionDescriptionHandler;
  if (!sdh) return;
  const audioEl = ensureRemoteAudioElement();
  if (!audioEl) return;

  clearRemoteAudio?.();
  const pc: RTCPeerConnection | undefined = sdh.peerConnection;
  const stream: MediaStream = sdh.remoteMediaStream ?? new MediaStream();
  const listeners = new AbortController();
  const options = {signal: listeners.signal};
  const play = () => {
    if (activeSession !== session || options.signal.aborted) return;
    if (audioEl.srcObject !== stream) audioEl.srcObject = stream;
    audioEl.muted = false;
    // 183 can resolve before the remote track arrives. Retry even when the stream is unchanged.
    void audioEl.play().catch(() => {
      if (!options.signal.aborted) document.addEventListener('pointerdown', play, {...options, once:true});
    });
  };
  const watch = (track: MediaStreamTrack) => {
    if (track.kind !== 'audio') return;
    if (!stream.getTrackById(track.id)) stream.addTrack(track);
    track.addEventListener('unmute', play, options);
    play();
  };
  pc?.addEventListener('track', event => watch(event.track), options);
  pc?.getReceivers().forEach(receiver => watch(receiver.track));
  stream.addEventListener('addtrack', play, options);
  document.addEventListener('visibilitychange', play, options);
  clearRemoteAudio = () => listeners.abort();
  play();
};

export const getWebPhoneAudioOutputs=()=>listVoipAudioOutputs(ensureRemoteAudioElement());
export const selectWebPhoneAudioOutput=(deviceId:string)=>setVoipAudioOutput(ensureRemoteAudioElement(),deviceId);

const setSessionAudioTrackMuted = (session: Session, muted: boolean) => {
  const sdh: any = session.sessionDescriptionHandler;
  const pc: RTCPeerConnection | undefined = sdh?.peerConnection || sdh?._peerConnection;
  if (!pc) return;
  pc.getSenders().forEach((sender) => {
    if (sender.track && sender.track.kind === 'audio') {
      sender.track.enabled = !muted;
    }
  });
};

const lookupCrmContactByPhone = async (rawPhone: string): Promise<WebPhoneMatchedContact | null> => {
  try {
    const contact=await resolveVoipContact(rawPhone);
    if(contact)return {moduleId:contact.moduleId,recordId:contact.recordId,title:contact.title,avatarUrl:contact.avatarUrl};
  } catch {
    // Non-blocking lookup
  }
  return null;
};

const logWebRtcCall = async (payload: Record<string, any>) => {
  if(isVoipMonitorTarget(payload.sourceNumber)||isVoipMonitorTarget(payload.destinationNumber))return;
  try {
    await supabase.functions.invoke('voip-session', {
      body: { action: 'log_webrtc_call', ...payload },
    });
  } catch {
    // Do not interrupt active audio call on telemetry failure
  }
};

const bindSessionLifecycle = (
  session: Session,
  meta: {
    callId: string;
    direction: WebPhoneCallDirection;
    remoteNumber: string;
    remoteDisplayName: string;
    avatarUrl?:string|null;
    contextModuleId?: string | null;
    contextRecordId?: string | null;
  },
) => {
  activeSession = session;
  const startedAtMs = Date.now();
  updateSnapshot({
    panelOpen: false,
    activeCall: {
      callId: meta.callId,
      direction: meta.direction,
      state: meta.direction === 'incoming' ? 'ringing' : 'connecting',
      remoteNumber: meta.remoteNumber,
      remoteDisplayName: meta.remoteDisplayName || meta.remoteNumber,
      avatarUrl:meta.avatarUrl||null,
      startedAtMs,
      answeredAtMs: null,
      muted: false,
      held: false,
      matchedContact: null,
      contextModuleId: meta.contextModuleId || null,
      contextRecordId: meta.contextRecordId || null,
    },
  });

  void lookupCrmContactByPhone(meta.remoteNumber).then(async(matched) => {
    if(snapshot.activeCall?.callId !== meta.callId)return;
    if(!matched){
      if(/^[0-9*#]{1,6}$/.test(meta.remoteNumber)){
        try{
          const directory=await searchVoipOperatorDirectory(meta.remoteNumber);
          const people=directory.items.filter(person=>person.phone===meta.remoteNumber);
          if(people.length===1&&snapshot.activeCall?.callId===meta.callId)updateSnapshot({activeCall:{...snapshot.activeCall,remoteDisplayName:people[0].title,avatarUrl:people[0].avatarUrl}});
        }catch{/* Directory lookup must not interrupt a call. */}
      }
      return;
    }
    updateSnapshot({
      activeCall: {
        ...snapshot.activeCall,
        matchedContact: matched,
        avatarUrl:matched.avatarUrl||snapshot.activeCall.avatarUrl||null,
        remoteDisplayName: matched.title || snapshot.activeCall.remoteDisplayName,
        contextModuleId: snapshot.activeCall.contextModuleId||matched.moduleId,
        contextRecordId: snapshot.activeCall.contextRecordId||matched.recordId,
      },
    });
    void logWebRtcCall({callId:meta.callId,direction:meta.direction,
      status:snapshot.activeCall?.state==='active'?'answered':'ringing',
      sourceNumber:meta.direction==='incoming'?meta.remoteNumber:snapshot.extension,
      destinationNumber:meta.direction==='outgoing'?meta.remoteNumber:snapshot.extension,
      extension:snapshot.extension,moduleId:matched.moduleId,recordId:matched.recordId});
  });

  void logWebRtcCall({
    callId: meta.callId,
    direction: meta.direction,
    status: 'ringing',
    sourceNumber: meta.direction === 'incoming' ? meta.remoteNumber : snapshot.extension,
    destinationNumber: meta.direction === 'outgoing' ? meta.remoteNumber : snapshot.extension,
    extension: snapshot.extension,
    moduleId: meta.contextModuleId,
    recordId: meta.contextRecordId,
  });

  session.stateChange.addListener((newState) => {
    if (activeSession !== session) return;
    if (newState === SessionState.Established) {
      stopVoipRingbackTone();
      attachRemoteAudio(session);
      const currentCall = snapshot.activeCall;
      if (currentCall && currentCall.callId === meta.callId) {
        updateSnapshot({
          activeCall: {
            ...currentCall,
            state: 'active',
            answeredAtMs: Date.now(),
          },
        });
      }
      void logWebRtcCall({
        callId: meta.callId,
        direction: meta.direction,
        status: 'answered',
        sourceNumber: meta.direction === 'incoming' ? meta.remoteNumber : snapshot.extension,
        destinationNumber: meta.direction === 'outgoing' ? meta.remoteNumber : snapshot.extension,
        extension: snapshot.extension,
      });
    } else if (newState === SessionState.Terminated) {
      stopVoipRingbackTone();
      const currentCall = snapshot.activeCall;
      const wasAnswered = Boolean(currentCall?.answeredAtMs);
      const talkSeconds = currentCall?.answeredAtMs
        ? Math.max(0, Math.round((Date.now() - currentCall.answeredAtMs) / 1000))
        : 0;
      activeSession = null;
      detachRemoteAudio();
      updateSnapshot({ activeCall: null });
      if (reconnectPending) scheduleVoipReconnect();
      void logWebRtcCall({
        callId: meta.callId,
        direction: meta.direction,
        status: wasAnswered ? 'completed' : 'missed',
        talkSeconds,
        sourceNumber: meta.direction === 'incoming' ? meta.remoteNumber : snapshot.extension,
        destinationNumber: meta.direction === 'outgoing' ? meta.remoteNumber : snapshot.extension,
        extension: snapshot.extension,
      });
    }
  });
};

const closeVoipWebPhone = async (preserveConnectionAttempt: boolean) => {
  disposeVoipRingbackTone();
  detachRemoteAudio();
  connectionGeneration++;
  if(bridgeHeartbeat){clearInterval(bridgeHeartbeat);bridgeHeartbeat=null;}
  const closingSession=activeSession,closingRegisterer=registerer,closingAgent=userAgent;
  const closingOwnership=releaseTabOwnership;releaseTabOwnership=null;
  activeSession=null;registerer=null;userAgent=null;currentConfig=null;
  if (!preserveConnectionAttempt) connectPromise = null;
  updateSnapshot({status:'idle',available:false,activeCall:null,extension:null,displayName:null,provider:null,errorMessage:null});
  if(closingSession?.state===SessionState.Established)await closingSession.bye().catch(()=>undefined);
  else if(closingSession instanceof Inviter)await closingSession.cancel().catch(()=>undefined);
  else if(closingSession instanceof Invitation)await closingSession.reject().catch(()=>undefined);
  if(closingRegisterer)await closingRegisterer.unregister().catch(()=>undefined);
  if(closingAgent)await closingAgent.stop().catch(()=>undefined);
  closingOwnership?.();
};

export const disconnectVoipWebPhone = () => {
  resetVoipReconnect();
  return closeVoipWebPhone(false);
};

export const connectVoipWebPhone = async (options?: { force?: boolean; route?: 'gateway' }): Promise<boolean> => {
  if (activeSession) return snapshot.status==='registered';
  if (connectPromise) return connectPromise;
  if (snapshot.status === 'registered' && userAgent && !options?.force) return true;

  if (reconnectTimer !== null) clearTimeout(reconnectTimer);
  reconnectTimer = null;
  reconnectPending = false;
  connectPromise = (async () => {
    let registrationFailure='transport';
    let generation=connectionGeneration;
    let retryAfterNetworkError = false;
    let attemptedConfig: WebPhoneSessionConfig | undefined;
    try {
      if (options?.force || userAgent) {
        const closing = closeVoipWebPhone(true);
        generation = connectionGeneration;
        await closing;
        if (generation !== connectionGeneration) return false;
      }
      updateSnapshot({ status: 'connecting', errorMessage: null });

      let configRequestedAt = Date.now();
      const readConfig=async()=>{
        configRequestedAt = Date.now();
        const {data,error}=await supabase.functions.invoke('voip-session',{body:{action:'get_webphone_session',route:options?.route}});
        if (error instanceof FunctionsFetchError) {
          retryAfterNetworkError = true;
          throw new Error('دسترسی شبکه به سرور تلفن قطع است.');
        }
        if(error||!data?.success)throw new Error('دریافت نشست تلفن زنده ناموفق بود.');
        return data as WebPhoneSessionConfig;
      };
      let cfg=await readConfig();
      const deadline=Date.now()+30_000;
      while(cfg.reason==='gateway_provisioning'&&Date.now()<deadline){
        if(generation!==connectionGeneration)return false;
        await new Promise(resolve=>setTimeout(resolve,2000));
        cfg=await readConfig();
      }
      if(generation!==connectionGeneration)return false;
      currentConfig = cfg;
      attemptedConfig = cfg;

      if (!cfg.enabled || !cfg.endpoint || !cfg.wssUrl) {
        resetVoipReconnect();
        updateSnapshot({
          available: cfg.reason !== 'plan_disabled' && cfg.reason !== 'user_disabled',
          status: 'disabled',
          extension: cfg.endpoint?.extension || null,
          displayName: cfg.endpoint?.displayName || null,
          provider: cfg.provider || null,
          errorMessage: cfg.message || null,
        });
        return false;
      }

      if(!releaseTabOwnership){
        const release=await acquireVoipTabOwnership(`${getSelectedOrganizationId()||'current'}:${cfg.sipDomain}:${cfg.endpoint.extension}`);
        if(generation!==connectionGeneration){release?.();return false;}
        if(!release){
          resetVoipReconnect();
          updateSnapshot({status:'error',available:false,errorMessage:'تلفن این حساب در تب دیگری متصل است. برای جابه‌جایی، اتصال را در همان تب ببندید و اینجا اتصال مجدد بزنید.'});
          return false;
        }
        releaseTabOwnership=release;
      }
      const uri = UserAgent.makeURI(cfg.endpoint.sipUri);
      if (!uri) throw new Error('آدرس SIP داخلی معتبر نیست.');

      let registrationWait:ReturnType<typeof createVoipRegistrationWait>|null=null;
      const ua = new UserAgent({
        logBuiltinEnabled:false,
        logConfiguration:false,
        uri,
        authorizationUsername: cfg.endpoint.authUsername || cfg.endpoint.pjsipId,
        authorizationPassword: cfg.endpoint.sipSecret,
        displayName: cfg.endpoint.displayName,
        transportOptions: {
          server: cfg.wssUrl,
          keepAliveInterval: 20,
        },
        sessionDescriptionHandlerFactoryOptions: {
          peerConnectionConfiguration: {
            iceServers: Array.isArray(cfg.iceServers) ? cfg.iceServers : [],
          },
        },
        delegate: {
          onDisconnect: () => {
            if(userAgent!==ua)return;
            retryAfterNetworkError = true;
            if(registrationFailure!=='registration_rejected')registrationFailure='transport';
            const message='اتصال وب‌سوکت تلفن قطع شد. آدرس WSS، گواهی و دسترسی شبکهٔ سرویس‌دهنده را بررسی کنید.';
            registrationWait?.fail(message);
            updateSnapshot({status:'error',errorMessage:message});
            if (!connectPromise) scheduleVoipReconnect();
          },
          onInvite: (invitation: Invitation) => {
            if (userAgent !== ua) return;
            if (activeSession) {
              void invitation.reject().catch(() => undefined);
              return;
            }
            if (typeof window !== 'undefined' && !nativeAlerts()) {
              prepareVoipRingbackTone();
              startVoipRingbackTone();
            }
            const fromUri = invitation.remoteIdentity?.uri;
            const callerNum = String(fromUri?.user || 'ناشناس').trim();
            const callerName = String(invitation.remoteIdentity?.displayName || callerNum).trim();
            bindSessionLifecycle(invitation, {
              callId: invitation.request.callId || `in_${Date.now()}`,
              direction: 'incoming',
              remoteNumber: callerNum,
              remoteDisplayName: callerName,
            });
          },
        },
      });

      const reg = new Registerer(ua, { expires: cfg.route === "gateway" ? 90 : 300 });
      reg.stateChange.addListener((state) => {
        if (registerer !== reg) return;
        if (state === RegistererState.Registered) {
          registrationWait?.success();
          updateSnapshot({
            available: true,
            status: 'registered',
            errorMessage: null,
            extension: cfg.endpoint?.extension || null,
            displayName: cfg.endpoint?.displayName || null,
            provider: cfg.provider || null,
          });
        } else if (state === RegistererState.Unregistered && snapshot.status !== 'idle') {
          updateSnapshot({ status: 'idle' });
        }
      });

      userAgent = ua;
      registerer = reg;
      try {
        await ua.start().catch(error => {
          retryAfterNetworkError = true;
          throw error;
        });
        if(generation!==connectionGeneration){await ua.stop().catch(()=>undefined);return false;}
        registrationWait=createVoipRegistrationWait();
        registrationFailure='registration_timeout';
        await reg.register({requestDelegate:{onReject:response=>{registrationFailure='registration_rejected';registrationWait?.fail(getSipRegistrationError(response.message.statusCode));}}});
        if(!await registrationWait.promise)throw new Error(registrationWait.getError()||'ثبت داخلی تأیید نشد.');
        if (generation !== connectionGeneration) return false;
        if (retryAfterNetworkError) throw new Error('اتصال وب‌سوکت تلفن هنگام ثبت داخلی قطع شد.');
      } catch(error) {
        registrationWait?.fail('اتصال حساب SIP متوقف شد.');
        if(registerer===reg)registerer=null;
        if(userAgent===ua)userAgent=null;
        await ua.stop().catch(()=>undefined);
        throw error;
      }

      resetVoipReconnect();
      updateSnapshot({
        available: true,
        extension: cfg.endpoint.extension,
        displayName: cfg.endpoint.displayName,
        provider: cfg.provider || null,
      });
      if (cfg.route === 'gateway') {
        let leaseRenewedAt = configRequestedAt;
        let renewing = false;
        bridgeHeartbeat = setInterval(async () => {
          if (renewing) return;
          renewing = true;
          const requestedAt = Date.now();
          try {
            const { data, error } = await supabase.functions.invoke('voip-session', {
              body: { action: 'get_webphone_session', route: 'gateway' },
            });
            if (userAgent !== ua) return;
            // The gateway removes its SIP contact when its five-minute lease expires.
            if (requestedAt - leaseRenewedAt >= 5 * 60_000 || data?.reason === 'gateway_provisioning') {
              updateSnapshot({ status: 'error', errorMessage: 'در حال اتصال دوباره به درگاه تلفن…' });
              scheduleVoipReconnect();
            }
            if (!error && data?.enabled) leaseRenewedAt = requestedAt;
          } finally {
            renewing = false;
          }
        }, 60_000);
      }
      return true;
    } catch (err: any) {
      if(generation!==connectionGeneration)return false;
      if(mayFallbackToVoipGateway(attemptedConfig?.route,attemptedConfig?.strategy,registrationFailure,!!activeSession)){
        const closing = closeVoipWebPhone(true);
        const fallbackGeneration = connectionGeneration;
        await closing;
        if (fallbackGeneration !== connectionGeneration) return false;
        connectPromise = null;
        return await connectVoipWebPhone({route:'gateway'});
      }
      updateSnapshot({
        available: true,
        status: 'error',
        errorMessage: String(err?.message || 'اتصال تلفن زنده تحت وب برقرار نشد.'),
      });
      if (retryAfterNetworkError) scheduleVoipReconnect();
      else resetVoipReconnect();
      return false;
    } finally {
      if(generation===connectionGeneration)connectPromise = null;
    }
  })();

  return connectPromise;
};

const formatVoipMicrophoneError = (error: unknown) => {
  if (error instanceof Error && ['NotAllowedError', 'PermissionDeniedError'].includes(error.name)) {
    return new Error('مرورگر اجازهٔ استفاده از میکروفون را نداده است. دسترسی میکروفون این سایت را در مرورگر و تنظیمات دستگاه بررسی کنید.');
  }
  return error;
};

export const dialWebPhone = async (
  rawTarget: string,
  context?: { moduleId?: string | null; recordId?: string | null; title?: string | null;avatarUrl?:string|null },
): Promise<boolean> => {
  const cleanTarget = String(rawTarget || '').trim();
  if (!cleanTarget) throw new Error('شماره مقصد وارد نشده است.');
  prepareVoipRingbackTone();
  if (activeSession) throw new Error('در حال حاضر یک تماس فعال وجود دارد.');

  const connected = snapshot.status === 'registered' && userAgent ? true : await connectVoipWebPhone();
  if (!connected || !userAgent || !currentConfig?.sipDomain) {
    throw new Error(snapshot.errorMessage || 'تلفن زنده تحت وب متصل نیست.');
  }

  const targetUri: URI | undefined = UserAgent.makeURI(`sip:${cleanTarget}@${currentConfig.sipDomain}`);
  if (!targetUri) throw new Error('شماره یا داخلی مقصد معتبر نیست.');

  await requestCallAudio();
  if (activeSession || !userAgent) throw new Error('وضعیت تلفن تغییر کرد. دوباره تلاش کنید.');
  const inviter = new Inviter(userAgent, targetUri, {
    earlyMedia:true,
    sessionDescriptionHandlerOptions: {
      constraints: { audio: true, video: false },
    },
  });

  bindSessionLifecycle(inviter, {
    callId: inviter.request.callId || `out_${Date.now()}`,
    direction: 'outgoing',
    remoteNumber: cleanTarget,
    remoteDisplayName: String(context?.title || cleanTarget).trim(),
    avatarUrl:context?.avatarUrl||null,
    contextModuleId: context?.moduleId || null,
    contextRecordId: context?.recordId || null,
  });

  await inviter.invite({requestDelegate:{
    onProgress:response=>{
      if(activeSession!==inviter)return;
      if(response.message.statusCode===180)startVoipRingbackTone();
      if(response.message.statusCode===183){stopVoipRingbackTone();attachRemoteAudio(inviter);}
    },
    onAccept:()=>stopVoipRingbackTone(),
    onReject:()=>stopVoipRingbackTone(),
  }}).catch((error: unknown) => { throw formatVoipMicrophoneError(error); });
  return true;
};

export const answerWebPhoneCall = async () => {
  const invitation = activeSession;
  if (!(invitation instanceof Invitation)) {
    throw new Error('تماس ورودی پایان یافته است.');
  }
  await requestCallAudio();
  if (invitation !== activeSession) throw new Error('تماس ورودی پایان یافته است.');
  stopVoipRingbackTone();
  await invitation.accept({
    sessionDescriptionHandlerOptions: {
      constraints: { audio: true, video: false },
    },
  }).catch((error: unknown) => { throw formatVoipMicrophoneError(error); });
  if (invitation.state !== SessionState.Established) {
    throw new Error('تماس پیش از برقراری ارتباط پایان یافت.');
  }
};

export const rejectOrHangupWebPhoneCall = async () => {
  const session = activeSession;
  if (!session) return;
  if (session.state === SessionState.Established) {
    await session.bye();
    return;
  }
  if (session instanceof Inviter) {
    await session.cancel();
    return;
  }
  if (session instanceof Invitation) {
    await session.reject();
  }
};

export const toggleMuteWebPhone = () => {
  if (!activeSession || !snapshot.activeCall) return;
  const nextMuted = !snapshot.activeCall.muted;
  setSessionAudioTrackMuted(activeSession, nextMuted);
  updateSnapshot({
    activeCall: { ...snapshot.activeCall, muted: nextMuted },
  });
};

export const toggleHoldWebPhone = async () => {
  if (!activeSession || !snapshot.activeCall) return;
  const nextHeld = !snapshot.activeCall.held;
  const options = {
    requestDelegate: undefined,
    sessionDescriptionHandlerModifiers: [
      (description: RTCSessionDescriptionInit) => {
        if (!description.sdp) return Promise.resolve(description);
        const sdp = nextHeld
          ? description.sdp.replace(/a=sendrecv/g, 'a=sendonly').replace(/a=recvonly/g, 'a=inactive')
          : description.sdp.replace(/a=sendonly/g, 'a=sendrecv').replace(/a=inactive/g, 'a=recvonly');
        return Promise.resolve({ ...description, sdp });
      },
    ],
  };
  await activeSession.invite(options);
  updateSnapshot({
    activeCall: { ...snapshot.activeCall, held: nextHeld },
  });
};

export const sendDtmfWebPhone = async (digit: string) => {
  if (!activeSession || activeSession.state !== SessionState.Established) return;
  const clean = String(digit || '').trim().slice(0, 1);
  if (!/^[0-9*#A-D]$/.test(clean)) return;
  await activeSession.info({
    requestOptions: {
      body: {
        contentDisposition: 'render',
        contentType: 'application/dtmf-relay',
        content: `Signal=${clean}\r\nDuration=160`,
      },
    },
  });
};

export const transferWebPhoneCall = async (targetExtension: string) => {
  if (!activeSession || activeSession.state !== SessionState.Established || !currentConfig?.sipDomain) return;
  const cleanTarget = String(targetExtension || '').replace(/[^\w*#+]/g, '').trim();
  if (!cleanTarget) throw new Error('شماره داخلی مقصد انتقال معتبر نیست.');
  const targetUri = UserAgent.makeURI(`sip:${cleanTarget}@${currentConfig.sipDomain}`);
  if (!targetUri) throw new Error('آدرس انتقال معتبر نیست.');
  await activeSession.refer(targetUri);
};

export const setVoipPanelOpen = (panelOpen: boolean) => {
  updateSnapshot({ panelOpen });
};

export const openVoipDialerWithNumber = (
  phone: string,
  contact?: { title?: string | null; moduleId?: string | null; recordId?: string | null; avatarUrl?: string | null },
) => {
  const cleanPhone = String(phone || '').replace(/[\s()-]/g, '').trim();
  if (!cleanPhone || typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('taze:open-voip-dialer', {
    detail: { phone: cleanPhone, contact: contact || null },
  }));
};

export const getVoipSnapshot = () => snapshot;

export const useVoipState = (): VoipWebPhoneSnapshot =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => snapshot,
    () => snapshot,
  );
