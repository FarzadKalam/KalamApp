import React, { useState } from 'react';
import { App } from 'antd';
import AiVoiceRecorder, { type RecordedVoice } from './AiVoiceRecorder';
import { supabase } from '../../supabaseClient';
import { blobToBase64 } from '../../utils/blobBase64';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import { getSelectedOrganizationId } from '../../utils/organizationContext';

type VoiceToTextButtonProps = {
  disabled?: boolean;
  size?: 'small' | 'middle' | 'large';
  className?: string;
  panel: HTMLDivElement | null;
  onTranscript: (transcript: string) => void | Promise<void>;
};

/** ضبط و بازبینی متن قبل از افزودن آن به فیلد. */
const VoiceToTextButton: React.FC<VoiceToTextButtonProps> = ({ disabled = false, size = 'small', className, panel, onTranscript }) => {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(false);

  const transcribe = async (voice: RecordedVoice, signal?: AbortSignal) => {
    const orgId = getSelectedOrganizationId();
    const data64 = await blobToBase64(voice.blob);
    const request = new AbortController();
    const abort = () => request.abort();
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
    const timer = window.setTimeout(abort, 47000);
    try {
      const { data, error } = await supabase.functions.invoke('ai-assistant', {
        headers: orgId ? { 'x-organization-id': orgId } : undefined,
        signal: request.signal,
        body: {
          action: 'transcribe_voice',
          surface: 'long_text',
          audio: {
            data: data64,
            mimeType: voice.mimeType,
            filename: voice.filename,
            durationMs: voice.durationMs,
          },
        },
      });
      if (error) throw error;
      if (data?.success === false) throw new Error(String(data?.message || 'تبدیل صوت به متن ناموفق بود.'));
      const transcript = String(data?.transcript || '').trim();
      if (!transcript) throw new Error('متنی از فایل صوتی دریافت نشد.');
      return transcript;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  };

  const handleVoice = async (voice: RecordedVoice) => {
    setLoading(true);
    try {
      const transcript = voice.transcript?.trim();
      if (!transcript) return;
      await onTranscript(transcript);
      message.success('متن گفتار به فیلد اضافه شد.');
    } catch (error: any) {
      message.error(toFaErrorMessage(error, 'تبدیل صوت به متن ناموفق بود.'));
    } finally {
      setLoading(false);
    }
  };

  return <AiVoiceRecorder disabled={disabled} loading={loading} size={size} className={className} buttonType="text" fieldPanel={panel} onSend={handleVoice} onTranscribe={transcribe} />;
};

export default VoiceToTextButton;
