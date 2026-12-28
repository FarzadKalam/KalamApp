const start = document.querySelector('#start');
const finish = document.querySelector('#finish');
const cancel = document.querySelector('#cancel');
const copy = document.querySelector('#copy');
const transcript = document.querySelector('#transcript');
const status = document.querySelector('#status');
let recording;
const CHUNK_SAMPLES = 32000;
const MAX_PENDING_SAMPLES = 16000 * 12;

async function request(path, item, pcm) {
  const response = await fetch(path, {
    method: 'POST',
    headers: item.id ? { 'x-recording': item.id } : {},
    body: pcm,
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('recognition_failed');
  return response.json();
}

function update(text) {
  transcript.value = text;
  copy.disabled = !text.trim();
}

async function drain(item, flush = false) {
  if (item.sending) await item.sending;
  if (recording !== item || item.sending || !item.buffered) return;
  const count = Math.min(CHUNK_SAMPLES, item.buffered);
  const pcm = new Int16Array(count);
  let offset = 0;
  while (offset < count) {
    const next = item.queue[0];
    const take = Math.min(next.length, count - offset);
    pcm.set(next.subarray(0, take), offset);
    offset += take;
    if (take === next.length) item.queue.shift();
    else item.queue[0] = next.subarray(take);
  }
  item.buffered -= count;
  item.sending = request('/chunk', item, pcm.buffer).then(result => {
    if (recording !== item) return;
    if (!item.edited) update(result.text || '');
    if (!item.finishing) status.textContent = item.buffered > CHUNK_SAMPLES ? 'گفتار دریافت می‌شود، متن کمی عقب‌تر است…' : 'در حال گوش دادن…';
  }).catch(() => close(item, 'پردازش صدا قطع شد. می‌توانید دوباره ضبط کنید.')).finally(() => {
    item.sending = undefined;
  });
  await item.sending;
  if ((flush || !item.finishing) && item.buffered) await drain(item, flush);
}

async function close(item, text, clear = false) {
  if (recording !== item) return;
  recording = undefined;
  item.stream?.getTracks().forEach(track => track.stop());
  item.node?.port.close();
  void item.context?.close().catch(() => {});
  if (item.id && !item.finalized) void request('/cancel', item).catch(() => {});
  if (clear) update('');
  start.disabled = false;
  finish.disabled = true;
  cancel.disabled = true;
  status.textContent = text;
}

transcript.addEventListener('input', () => {
  if (recording) recording.edited = true;
  copy.disabled = !transcript.value.trim();
});
copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(transcript.value);
    status.textContent = 'متن کپی شد.';
  } catch {
    transcript.select();
    status.textContent = 'متن انتخاب شد و می‌توانید آن را کپی کنید.';
  }
});
start.addEventListener('click', async () => {
  if (recording) return;
  const item = { queue: [], buffered: 0 };
  recording = item;
  start.disabled = true;
  update('');
  status.textContent = 'در حال گرفتن دسترسی به میکروفون…';
  try {
    item.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, channelCount: 1 } });
    item.context = new AudioContext();
    await item.context.resume();
    if (item.context.sampleRate < 16000) throw new Error('unsupported_sample_rate');
    await item.context.audioWorklet.addModule('/tinyasr-pcm.js');
    item.id = (await request('/start', item)).id;
    const source = item.context.createMediaStreamSource(item.stream);
    item.node = new AudioWorkletNode(item.context, 'tinyasr-pcm', { channelCount: 1 });
    item.node.port.onmessage = ({ data }) => {
      if (data === 'finished') { item.flush?.(); return; }
      if (recording !== item || !(data instanceof Int16Array)) return;
      item.buffered += data.length;
      if (item.buffered > MAX_PENDING_SAMPLES) {
        void close(item, 'پردازش بیش از ۱۲ ثانیه عقب افتاد. یک بار دیگر امتحان کنید.');
        return;
      }
      item.queue.push(data);
      if (!item.sending && !item.finishing) void drain(item);
    };
    source.connect(item.node);
    item.node.connect(item.context.destination);
    finish.disabled = false;
    cancel.disabled = false;
    status.textContent = 'در حال گوش دادن…';
  } catch (error) {
    const denied = ['NotAllowedError', 'NotFoundError', 'NotReadableError'].includes(error?.name);
    await close(item, denied ? 'میکروفون در دسترس نیست. مجوز مرورگر و اتصال میکروفون را بررسی کنید.' : 'ضبط شروع نشد. صفحه را دوباره باز کنید.');
  }
});
finish.addEventListener('click', async () => {
  const item = recording;
  if (!item?.node || finish.disabled) return;
  finish.disabled = true;
  item.finishing = true;
  status.textContent = 'در حال آماده کردن متن نهایی…';
  try {
    await new Promise(resolve => {
      const timer = setTimeout(resolve, 300);
      item.flush = () => { clearTimeout(timer); resolve(); };
      item.node.port.postMessage('finish');
    });
    item.stream.getTracks().forEach(track => track.stop());
    await drain(item, true);
    if (recording !== item) return;
    const result = await request('/finish', item);
    item.finalized = true;
    if (recording === item && !item.edited) update(result.text || '');
    await close(item, transcript.value.trim() ? 'متن آماده است و می‌توانید آن را ویرایش کنید.' : 'گفتار قابل تشخیصی پیدا نشد.');
  } catch {
    await close(item, 'دریافت متن نهایی ممکن نشد. دوباره امتحان کنید.');
  }
});
cancel.addEventListener('click', () => { if (recording) void close(recording, 'ضبط لغو شد.', true); });
