const aborted = () => new DOMException('درخواست جایگزین شد.', 'AbortError');

/** One transport at a time. Repeated refreshes collapse into one trailing read. */
export function createInstagramRequestQueue<T>() {
  type Entry = { key: string; task: (signal: AbortSignal) => Promise<T>; controller: AbortController;
    promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void };
  let running: Entry | undefined, pending: Entry | undefined;
  const start = (entry: Entry) => {
    running = entry;
    void (async () => {
      try {
        const value = await entry.task(entry.controller.signal);
        if (entry.controller.signal.aborted) throw aborted();
        entry.resolve(value);
      } catch (error) { entry.reject(entry.controller.signal.aborted ? aborted() : error); }
      finally {
        running = undefined;
        const next = pending; pending = undefined;
        if (next) start(next);
      }
    })();
  };
  return {
    request(key: string, task: Entry['task'], refresh = false): Promise<T> {
      if (pending?.key === key) return pending.promise;
      if (running?.key === key && !running.controller.signal.aborted && !refresh && !pending) return running.promise;
      if (pending) { pending.reject(aborted()); pending = undefined; }
      let resolve!: Entry['resolve'], reject!: Entry['reject'];
      const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
      const entry: Entry = { key, task, controller: new AbortController(), promise, resolve, reject };
      if (running) {
        pending = entry;
        if (running.key !== key) running.controller.abort();
      } else start(entry);
      return promise;
    },
    cancel() {
      if (pending) { pending.reject(aborted()); pending = undefined; }
      running?.controller.abort();
    },
  };
}

/** Deduplicate overlapping batches by record, with organization/viewer isolation. */
export function createInstagramMediaCoordinator(ttl = 300_000, capacity = 2000, now = Date.now) {
  type Entry = { expires: number; pending?: Promise<void> };
  const records = new Map<string, Entry>();
  const prune = () => {
    for (const [key, entry] of records) if (!entry.pending && entry.expires <= now()) records.delete(key);
    for (const [key, entry] of records) {
      if (records.size <= capacity) break;
      if (!entry.pending) records.delete(key);
    }
  };
  return {
    async enqueue(scope: readonly string[], ids: readonly string[], send: (missing: string[]) => Promise<void>) {
      prune();
      const keyFor = (id: string) => JSON.stringify([...scope, id]);
      const missing: string[] = [], waiting = new Set<Promise<void>>();
      for (const id of new Set(ids)) {
        const entry = records.get(keyFor(id));
        if (entry?.pending) waiting.add(entry.pending);
        else if (!entry || entry.expires <= now()) missing.push(id);
      }
      if (missing.length) {
        const entry: Entry = { expires: Infinity };
        const work = Promise.resolve().then(() => send(missing)).then(() => {
          entry.expires = now() + ttl; entry.pending = undefined;
        }, error => {
          for (const id of missing) if (records.get(keyFor(id)) === entry) records.delete(keyFor(id));
          throw error;
        }).finally(prune);
        entry.pending = work;
        for (const id of missing) records.set(keyFor(id), entry);
        waiting.add(work);
      }
      await Promise.all(waiting);
    },
  };
}
