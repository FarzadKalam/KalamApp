// @vitest-environment node
import {describe,it,expect,vi} from 'vitest';
import {createInstagramMediaCoordinator,createInstagramRequestQueue} from './instagramRequestCoordinator';
const deferred=<T>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(yes=>{resolve=yes;});return {promise,resolve};};

describe('Instagram read coordination',()=>{
 it('shares duplicate reads and coalesces a burst into one trailing refresh',async()=>{
  const queue=createInstagramRequestQueue<number>(),first=deferred<number>(),second=deferred<number>();
  const run=vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const a=queue.request('org/user/filter',run);
  expect(queue.request('org/user/filter',run)).toBe(a);
  const b=queue.request('org/user/filter',run,true);
  for(let i=0;i<20;i++)expect(queue.request('org/user/filter',run,true)).toBe(b);
  expect(run).toHaveBeenCalledTimes(1);
  first.resolve(1);expect(await a).toBe(1);
  await Promise.resolve();expect(run).toHaveBeenCalledTimes(2);
  second.resolve(2);expect(await b).toBe(2);
 });
 it('aborts obsolete filters, drops queued intermediates and never overlaps transports',async()=>{
  const queue=createInstagramRequestQueue<number>(),old=deferred<number>();let oldSignal!:AbortSignal;
  const a=queue.request('org/user/a',signal=>{oldSignal=signal;return old.promise;}).catch(error=>error.name);
  const b=queue.request('org/user/b',async()=>2).catch(error=>error.name);
  const latest=vi.fn(async()=>3),c=queue.request('org/other-user/c',latest);
  expect(oldSignal.aborted).toBe(true);expect(latest).not.toHaveBeenCalled();
  expect(await b).toBe('AbortError');old.resolve(1);
  expect(await a).toBe('AbortError');expect(await c).toBe(3);
 });
 it('cancels on unmount and allows retry after a failed read',async()=>{
  const queue=createInstagramRequestQueue<number>(),old=deferred<number>();
  const a=queue.request('a',()=>old.promise).catch(error=>error.name);
  const b=queue.request('b',async()=>2).catch(error=>error.name);
  queue.cancel();old.resolve(1);
  expect(await a).toBe('AbortError');expect(await b).toBe('AbortError');
  await expect(queue.request('a',async()=>{throw new Error('offline');})).rejects.toThrow('offline');
  expect(await queue.request('a',async()=>4)).toBe(4);
 });
});

describe('Instagram media batches',()=>{
 it('sends 50 shared avatars once while moving through the 9 conversations in the HAR',async()=>{
  const coordinator=createInstagramMediaCoordinator(),send=vi.fn(async()=>{});
  const common=Array.from({length:50},(_,i)=>`avatar-${i}`);
  for(let i=0;i<9;i++)await coordinator.enqueue(['org','viewer'],[...common,`message-${i}`],send);
  expect(send.mock.calls).toHaveLength(9);
  expect((send.mock.calls as unknown as string[][][]).map(call=>call[0].length)).toEqual([51,1,1,1,1,1,1,1,1]);
 });
 it('reserves overlapping records while a batch is pending and retries failed records',async()=>{
  const coordinator=createInstagramMediaCoordinator(),first=deferred<void>(),send=vi.fn<(ids:string[])=>Promise<void>>().mockReturnValueOnce(first.promise).mockResolvedValue(undefined);
  const a=coordinator.enqueue(['org','viewer'],['a','b'],send);
  const b=coordinator.enqueue(['org','viewer'],['b','c'],send);
  await Promise.resolve();expect(send.mock.calls).toEqual([[['a','b']],[['c']]]);
  first.resolve();await Promise.all([a,b]);
  const fail=vi.fn(async()=>{throw new Error('offline');});
  await expect(coordinator.enqueue(['org','viewer'],['d'],fail)).rejects.toThrow('offline');
  await coordinator.enqueue(['org','viewer'],['d'],send);expect(send).toHaveBeenLastCalledWith(['d']);
 });
 it('expires successful reservations, bounds memory and isolates organizations and viewers',async()=>{
  let time=0;const coordinator=createInstagramMediaCoordinator(100,2,()=>time),send=vi.fn(async(_ids:string[])=>{});
  await coordinator.enqueue(['org','viewer'],['a'],send);
  await coordinator.enqueue(['org','viewer'],['a'],send);expect(send).toHaveBeenCalledTimes(1);
  await coordinator.enqueue(['org','other'],['a'],send);
  await coordinator.enqueue(['other','viewer'],['a'],send);expect(send).toHaveBeenCalledTimes(3);
  await coordinator.enqueue(['org','viewer'],['a'],send);expect(send).toHaveBeenCalledTimes(4);
  time=101;await coordinator.enqueue(['org','viewer'],['a'],send);expect(send).toHaveBeenCalledTimes(5);
 });
});
