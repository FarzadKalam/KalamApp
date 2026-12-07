import { useEffect, useState } from 'react';
import { Alert, Spin } from 'antd';
import { Helmet } from 'react-helmet-async';
import { useParams } from 'react-router-dom';
import { supabasePublic } from '../supabaseClient';
import { DigitalCardSurface, DigitalCardWidgetView } from '../components/businessCard/DigitalCardPreview';
import type { CardBrand, CardWidget } from '../utils/digitalBusinessCard';

type PublishedCard = { brand: CardBrand; widgets: CardWidget[] };
const validToken = (token: string) => /^[0-9a-f]{32}$/.test(token);

function PublishedCardContent({ token }: { token: string }) {
  const [card, setCard] = useState<PublishedCard | null>(null);
  const [status, setStatus] = useState<'loading' | 'missing' | 'error' | 'ready'>(validToken(token) ? 'loading' : 'missing');

  useEffect(() => {
    if (!validToken(token)) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const { data, error } = await supabasePublic.rpc('get_published_digital_card', { p_token: token })
          .abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error) throw error;
        if (!data?.brand || !Array.isArray(data.widgets)) {
          setStatus('missing');
          return;
        }
        setCard(data);
        setStatus('ready');
      } catch {
        if (!controller.signal.aborted) setStatus('error');
      }
    })();
    return () => controller.abort();
  }, [token]);

  return (
    <main className="digital-card-public" dir="rtl">
      <Helmet><title>{card ? `${card.brand.name} | کارت ویزیت دیجیتال` : 'کارت ویزیت دیجیتال'}</title></Helmet>
      {status === 'loading' && <div className="p-8"><Spin aria-label="در حال بارگذاری کارت" /></div>}
      {status === 'missing' && <Alert className="m-4" type="info" showIcon message="این کارت ویزیت در دسترس نیست." />}
      {status === 'error' && <Alert className="m-4" type="error" showIcon message="بارگذاری کارت ویزیت ناموفق بود." />}
      {card && <DigitalCardSurface brand={card.brand} publicPage>
        {card.widgets.map((widget) => <DigitalCardWidgetView key={widget.id} widget={widget} interactive />)}
      </DigitalCardSurface>}
    </main>
  );
}

export default function PublishedDigitalBusinessCardPage() {
  const { token = '' } = useParams<{ token: string }>();
  return <PublishedCardContent key={token} token={token} />;
}
