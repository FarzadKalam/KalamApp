// @vitest-environment node
import {afterEach,expect,it,vi} from 'vitest';
import { FunctionsFetchError } from '@supabase/supabase-js';
const mocks=vi.hoisted(()=>({invoke:vi.fn(),constructed:[] as any[],inviteError:null as Error|null}));
const callAudio=vi.hoisted(()=>({prepareVoipRingbackTone:vi.fn(),startVoipRingbackTone:vi.fn(),stopVoipRingbackTone:vi.fn(),disposeVoipRingbackTone:vi.fn()}));
vi.mock('./voipRingbackTone',()=>callAudio);
vi.mock('../supabaseClient',()=>({supabase:{functions:{invoke:mocks.invoke}}}));
vi.mock('./voipContactContext',()=>({resolveVoipContact:vi.fn(async()=>null)}));
vi.mock('sip.js',()=>{
 class UserAgent{
  static makeURI=(value:string)=>({value});
  start=vi.fn(async()=>{});stop=vi.fn(async()=>{});
  constructor(public options:any){mocks.constructed.push(this);}
 }
 class Registerer{
  listener:(state:string)=>void=()=>{};
  stateChange={addListener:(fn:any)=>{this.listener=fn;}};
  register=async()=>{this.listener('Registered');};unregister=async()=>{};
 }
 class Inviter{
  static last:Inviter;
  request={callId:'fixture-call'};state='Initial';listener:(state:string)=>void=()=>{};
  stateChange={addListener:(fn:any)=>{this.listener=fn;}};
  inviteOptions:any;
  constructor(public ua:any,public uri:any,public options:any){Inviter.last=this;}
  invite=async(options:any)=>{this.inviteOptions=options;if(mocks.inviteError)throw mocks.inviteError;};cancel=async()=>{};
 }
 class Invitation {
  request = { callId: 'incoming-fixture' };
  state = 'Initial';
  listener = (_state: string) => {};
  stateChange = { addListener: (listener: (state: string) => void) => { this.listener = listener; } };
  transition(state: string) {
   this.state = state;
   this.listener(state);
  }
  accept = vi.fn(async () => { this.transition('Established'); });
  reject = vi.fn(async () => { this.transition('Terminated'); });
  bye = vi.fn(async () => { this.transition('Terminated'); });
 }
 return {UserAgent,Registerer,RegistererState:{Registered:'Registered',Unregistered:'Unregistered'},Invitation,Inviter,Session:class{},URI:class{},SessionState:{Established:'Established',Terminated:'Terminated'}};
});
import {answerWebPhoneCall,connectVoipWebPhone,disconnectVoipWebPhone,getVoipSnapshot,dialWebPhone} from './voipStore';
import {Invitation,Inviter} from 'sip.js';
const config=(displayName:string)=>({success:true,enabled:true,route:'direct',strategy:'direct',wssUrl:'wss://pbx.example.test/ws',sipDomain:'pbx.example.test',endpoint:{extension:'101',displayName,pjsipId:'101',sipUri:'sip:101@pbx.example.test',sipSecret:'fixture-secret',transport:'wss'}});
afterEach(async()=>{await disconnectVoipWebPhone();vi.useRealTimers();vi.clearAllMocks();mocks.constructed.length=0;mocks.inviteError=null;});
it('ignores a previous organization session that arrives after disconnect',async()=>{
 let resolveOld:(value:any)=>void=()=>{};
 mocks.invoke.mockImplementationOnce(()=>new Promise(resolve=>{resolveOld=resolve;}));
 const old=connectVoipWebPhone();await disconnectVoipWebPhone();
 mocks.invoke.mockResolvedValueOnce({data:config('سازمان جدید'),error:null});
 expect(await connectVoipWebPhone()).toBe(true);
 resolveOld({data:config('سازمان قبلی'),error:null});expect(await old).toBe(false);
 expect(getVoipSnapshot().displayName).toBe('سازمان جدید');expect(mocks.constructed).toHaveLength(1);
});
it('clears contact identity before asynchronous transport teardown finishes',async()=>{
 mocks.invoke.mockResolvedValue({data:config('مخاطب قبلی'),error:null});await connectVoipWebPhone();
 let finish:()=>void=()=>{};const teardown=new Promise<void>(resolve=>{finish=resolve;});mocks.constructed[0].stop=vi.fn(()=>teardown);
 const disconnect=disconnectVoipWebPhone();
 expect(getVoipSnapshot()).toMatchObject({activeCall:null,displayName:null,provider:null,extension:null});
 await Promise.resolve();finish();await disconnect;
});
it('rings only on real SIP ringing and stops on early media, rejection and termination',async()=>{
 mocks.invoke.mockResolvedValue({data:config('مخاطب'),error:null});
 await dialWebPhone('09120000000');
 const call=(Inviter as any).last;
 expect(call.options.earlyMedia).toBe(true);expect(callAudio.prepareVoipRingbackTone).toHaveBeenCalledOnce();
 expect(callAudio.startVoipRingbackTone).not.toHaveBeenCalled();
 call.inviteOptions.requestDelegate.onProgress({message:{statusCode:180}});
 expect(callAudio.startVoipRingbackTone).toHaveBeenCalledOnce();
 call.inviteOptions.requestDelegate.onProgress({message:{statusCode:183}});
 expect(callAudio.stopVoipRingbackTone).toHaveBeenCalledTimes(1);
 call.inviteOptions.requestDelegate.onReject();expect(callAudio.stopVoipRingbackTone).toHaveBeenCalledTimes(2);
 call.listener('Terminated');expect(callAudio.stopVoipRingbackTone).toHaveBeenCalledTimes(3);
});

it('identifies a browser microphone rejection separately from account permissions', async () => {
 mocks.invoke.mockResolvedValue({ data: config('مخاطب'), error: null });
 mocks.inviteError = new DOMException('Permission denied', 'NotAllowedError');
 await expect(dialWebPhone('09120000000')).rejects.toThrow('مرورگر اجازهٔ استفاده از میکروفون را نداده است');
});

it('registers the phone after a temporary API network failure', async () => {
 vi.useFakeTimers();
 mocks.invoke
  .mockResolvedValueOnce({ data: null, error: new FunctionsFetchError(new TypeError('Failed to fetch')) })
  .mockResolvedValueOnce({ data: config('داخلی'), error: null });

 expect(await connectVoipWebPhone()).toBe(false);
 await vi.advanceTimersByTimeAsync(2_000);
 expect(getVoipSnapshot().status).toBe('registered');
 expect(mocks.invoke).toHaveBeenCalledTimes(2);
});

it('re-registers after the SIP connection drops and the current call ends', async () => {
 vi.useFakeTimers();
 mocks.invoke.mockResolvedValue({ data: config('داخلی'), error: null });
 await connectVoipWebPhone();
 const connectedAgent = mocks.constructed[0];
 expect(connectedAgent.options.transportOptions.keepAliveInterval).toBe(20);
 const call = new (Invitation as any)();
 call.remoteIdentity = {uri:{user:'100'},displayName:'پشتیبانی'};
 connectedAgent.options.delegate.onInvite(call);
 expect(getVoipSnapshot().activeCall).toMatchObject({state:'ringing', remoteDisplayName:'پشتیبانی', remoteNumber:'100'});
 await answerWebPhoneCall();
 expect(getVoipSnapshot().activeCall?.state).toBe('active');

 connectedAgent.options.delegate.onDisconnect();
 await vi.advanceTimersByTimeAsync(5_000);
 expect(connectedAgent.stop).not.toHaveBeenCalled();
 call.transition('Terminated');
 await vi.advanceTimersByTimeAsync(2_000);
 expect(connectedAgent.stop).toHaveBeenCalledOnce();
 expect(mocks.constructed).toHaveLength(2);
 expect(getVoipSnapshot().status).toBe('registered');
});

it('cancels automatic recovery when the user disconnects the phone', async () => {
 vi.useFakeTimers();
 mocks.invoke.mockResolvedValue({ data: config('داخلی'), error: null });
 await connectVoipWebPhone();
 mocks.constructed[0].options.delegate.onDisconnect();
 await disconnectVoipWebPhone();
 await vi.advanceTimersByTimeAsync(30_000);
 expect(mocks.constructed).toHaveLength(1);
 expect(getVoipSnapshot().status).toBe('idle');
});

it('renews an expired gateway lease and re-registers even if the SIP socket stayed open', async () => {
 vi.useFakeTimers();
 const gatewayConfig = { ...config('داخلی'), route: 'gateway', strategy: 'gateway' };
 mocks.invoke.mockResolvedValueOnce({ data: gatewayConfig, error: null });
 for (let attempt = 0; attempt < 4; attempt++) {
  mocks.invoke.mockResolvedValueOnce({ data: null, error: new FunctionsFetchError(new TypeError('Failed to fetch')) });
 }
 mocks.invoke.mockResolvedValue({ data: gatewayConfig, error: null });

 await connectVoipWebPhone();
 await vi.advanceTimersByTimeAsync(4 * 60_000);
 expect(mocks.constructed).toHaveLength(1);
 expect(getVoipSnapshot().status).toBe('registered');
 await vi.advanceTimersByTimeAsync(62_000);
 expect(mocks.constructed).toHaveLength(2);
 expect(getVoipSnapshot().status).toBe('registered');
});

it('reports an incoming call that ends while the browser is answering it', async () => {
 mocks.invoke.mockResolvedValue({ data: config('داخلی'), error: null });
 await connectVoipWebPhone();
 const call = new (Invitation as any)();
 call.accept.mockImplementation(async () => { call.transition('Terminated'); });
 mocks.constructed[0].options.delegate.onInvite(call);

 await expect(answerWebPhoneCall()).rejects.toThrow('تماس پیش از برقراری ارتباط پایان یافت');
 expect(getVoipSnapshot().activeCall).toBeNull();
});
