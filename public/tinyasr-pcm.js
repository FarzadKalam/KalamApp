// Capture mono PCM without replaying the microphone through the speakers.
class TinyAsrPcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Int16Array(8000);
    this.length = 0;
    this.phase = 0;
    this.sum = 0;
    this.count = 0;
    this.stopped = false;
    this.port.onmessage = ({ data }) => {
      if (data !== 'finish') return;
      this.stopped = true;
      this.send();
      this.port.postMessage('finished');
    };
  }

  send() {
    if (!this.length) return;
    const pcm = this.buffer.slice(0, this.length);
    this.length = 0;
    this.port.postMessage(pcm, [pcm.buffer]);
  }

  process(inputs) {
    if (this.stopped) return false;
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const sample of channel) {
      this.sum += sample;
      this.count++;
      this.phase += 16000;
      if (this.phase < sampleRate) continue;
      this.phase -= sampleRate;
      this.buffer[this.length++] = Math.round(Math.max(-1, Math.min(1, this.sum / this.count)) * 32767);
      this.sum = 0;
      this.count = 0;
      if (this.length === this.buffer.length) this.send();
    }
    return true;
  }
}

registerProcessor('tinyasr-pcm', TinyAsrPcm);
