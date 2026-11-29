export async function sendOtpSms({ supabaseUrl, anonKey, hookSecret, phone, code }: {
  supabaseUrl: string;
  anonKey: string;
  hookSecret: string;
  phone: string;
  code: string;
}): Promise<void> {
  const url = new URL(`${supabaseUrl}/functions/v1/send-sms`);
  if (hookSecret) url.searchParams.set('hook_secret', hookSecret);
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: anonKey },
    body: JSON.stringify({ phone, otp: code }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.error || result?.ok === false) throw new Error('OTP_SMS_DELIVERY_FAILED');
}
