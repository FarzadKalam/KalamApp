import { validateInstagramAttachment } from '../supabase/functions/_shared/instagram-media';

/** Browser voice recordings commonly use WebM; BoxAPI's audio endpoint requires WAV/AAC/M4A/MP4. */
export async function prepareInstagramUpload(file: File, imageOnly = false): Promise<File> {
  if (file.type.startsWith('audio/') && /\.(webm|weba|ogg|opus)$/i.test(file.name)) {
    if (file.size > 25 * 1024 * 1024) throw new Error('حجم فایل صوتی باید حداکثر ۲۵ مگابایت باشد.');
    const context = new AudioContext();
    try {
      const audio = await context.decodeAudioData(await file.arrayBuffer());
      const channels = Math.min(2, audio.numberOfChannels), samples = audio.length;
      const bytes = new ArrayBuffer(44 + samples * channels * 2), view = new DataView(bytes);
      const write = (at: number, value: string) => { for (let i=0;i<value.length;i++)view.setUint8(at+i,value.charCodeAt(i)); };
      write(0,'RIFF'); view.setUint32(4,bytes.byteLength-8,true); write(8,'WAVE'); write(12,'fmt ');
      view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,channels,true);
      view.setUint32(24,audio.sampleRate,true);view.setUint32(28,audio.sampleRate*channels*2,true);
      view.setUint16(32,channels*2,true);view.setUint16(34,16,true);write(36,'data');view.setUint32(40,bytes.byteLength-44,true);
      const buffers=Array.from({length:channels},(_,index)=>audio.getChannelData(index));
      for(let sample=0;sample<samples;sample++)for(let channel=0;channel<channels;channel++) {
        const value=Math.max(-1,Math.min(1,buffers[channel][sample]));
        view.setInt16(44+(sample*channels+channel)*2,value<0?value*32768:value*32767,true);
      }
      const result=new File([bytes],file.name.replace(/\.[^.]+$/,'.wav'),{type:'audio/wav'});
      validateInstagramAttachment({name:result.name,mimeType:result.type,sizeBytes:result.size},imageOnly);
      return result;
    } finally {await context.close();}
  }
  validateInstagramAttachment({name:file.name,mimeType:file.type,sizeBytes:file.size},imageOnly);
  return file;
}
