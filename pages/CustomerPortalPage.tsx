import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Card, ConfigProvider, Empty, Form, Input, List, Space, Spin, Tag, Typography, theme } from 'antd';
import { FileTextOutlined, FormOutlined, GiftOutlined, HomeOutlined, MessageOutlined } from '@ant-design/icons';
import { Link, NavLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { DEFAULT_BRANDING, BRAND_PALETTE_PRESETS } from '../theme/brandTheme';
import { normalizeOtpPhone, normalizeOtpToken, OTP_RESEND_SECONDS } from '../utils/otpAuth';
import { callCustomerPortal, CustomerPortalError, getCustomerPortalSession, saveCustomerPortalSession, type CustomerPortalCall } from '../utils/customerPortal';
import CustomerPortalAwards, { portalAmount, portalDate, type PortalAward } from '../components/customerPortal/CustomerPortalAwards';
import CustomerPortalTicketThread, { PortalTicketStatus, type PortalTicket, type PortalTicketMessage } from '../components/customerPortal/CustomerPortalTicketThread';
import { usePublicTimeTheme } from '../components/public/PublicThemeBoundary';
import { normalizePublicAssetUrl } from '../utils/assetUrl';

const InvoicePublicPage = lazy(() => import('./InvoicePublicPage'));
const InquiryForm = lazy(() => import('./InquiryForm'));
const { Title, Text } = Typography;

type Brand = { title: string; palette?: string; logo?: string; currency?: string; primary?: string };
type Home = {
  name: string; club: boolean; invoices: boolean; surveys: boolean; tickets: boolean;
  rewards?: PortalAward[];
  level?: { label: string; color?: string; dueAt?: string; next?: { name: string; purchases: number; spend: number; days: number; requiresPurchase: boolean } };
};
type LevelChange = { id: string; date: string; from: string; to: string; rewards: number };
type Invoice = { id: string; title?: string; code?: string; amount: number; remaining: number; date?: string; status: string };
type Survey = { id: string; title: string; targetTitle: string; answeredAt?: string };
type Ticket = PortalTicket & { messages: PortalTicketMessage[] };

function LoadState() { return <div className="grid min-h-40 place-items-center" role="status" aria-label="در حال بارگیری"><Spin /></div>; }

function usePortalData<T>(call: CustomerPortalCall, action: string, params: Record<string, unknown> = {}) {
  const key = JSON.stringify(params);
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>();
  const [revision, setRevision] = useState(0);
  const requestKey = `${action}:${key}:${revision}`;
  useEffect(() => {
    let active = true;
    void call<T>(action, JSON.parse(key)).then((data) => {
      if (active) setState({ key: requestKey, data });
    }).catch((error) => {
      if (active) setState({ key: requestKey, error: error instanceof Error ? error.message : 'بارگیری ناموفق بود.' });
    });
    return () => { active = false; };
  }, [action, call, key, requestKey]);
  return { ...(state?.key === requestKey ? state : undefined), reload: () => setRevision((old) => old + 1) };
}

function PageError({ error, reload }: { error: string; reload?: () => void }) {
  return <Alert type="warning" showIcon message={error} action={reload && <Button onClick={reload}>تلاش دوباره</Button>} />;
}

function PortalLogin({ call, onLogin }: { call: CustomerPortalCall; onLogin: (token: string) => void }) {
  const [phone, setPhone] = useState('');
  const [challenge, setChallenge] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const [second, setSecond] = useState(Date.now());
  const remaining = Math.max(0, Math.ceil((resendAt - second) / 1000));
  useEffect(() => {
    if (!challenge) return;
    const timer = window.setInterval(() => setSecond(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [challenge]);
  async function start() {
    const normalized = normalizeOtpPhone(phone);
    if (!normalized) { setError('شمارهٔ موبایل معتبر وارد کنید.'); return; }
    setBusy(true);
    setError('');
    try {
      const result = await call<{ challenge: string }>('otpRequest', { phone: normalized });
      setChallenge(result.challenge);
      setCode('');
      setSecond(Date.now());
      setResendAt(Date.now() + OTP_RESEND_SECONDS * 1000);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'درخواست کد ناموفق بود.'); }
    finally { setBusy(false); }
  }
  async function verify() {
    setBusy(true);
    setError('');
    try {
      const result = await call<{ session: string }>('otpVerify', { id: challenge, code: normalizeOtpToken(code) });
      onLogin(result.session);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'ورود ناموفق بود.'); }
    finally { setBusy(false); }
  }
  return <Card className="mx-auto mt-8 max-w-md" title="ورود به پنل مشتری">
    <Form layout="vertical" onFinish={challenge ? verify : start}>
      {challenge ? <>
        <p>اگر برای این شماره دسترسی فعال باشد، کد ورود پیامک می‌شود.</p>
        <Form.Item label="کد شش‌رقمی" htmlFor="portal-otp"><Input id="portal-otp" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(normalizeOtpToken(event.target.value))} /></Form.Item>
      </> : <Form.Item label="شمارهٔ موبایل ثبت‌شده" htmlFor="portal-phone">
        <Input id="portal-phone" dir="ltr" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} />
      </Form.Item>}
      {error && <Alert className="mb-3" type="error" message={error} showIcon />}
      <Button block className="min-h-11" type="primary" htmlType="submit" loading={busy} disabled={Boolean(challenge && code.length !== 6)}>{challenge ? 'ورود' : 'دریافت کد'}</Button>
      {challenge && <Space wrap className="mt-2">
        <Button className="min-h-11" type="link" disabled={busy} onClick={() => { setChallenge(''); setError(''); }}>تغییر شماره</Button>
        <Button className="min-h-11" disabled={busy || remaining > 0} onClick={() => void start()}>{remaining ? `ارسال مجدد در ${portalAmount(remaining)} ثانیه` : 'ارسال مجدد کد'}</Button>
      </Space>}
    </Form>
  </Card>;
}

function PortalHome({ home, root, currency }: { home: Home; root: string; currency?: string }) {
  const level = home.level;
  return <div className="space-y-4">
    <Title level={2} className="!mb-0">سلام، {home.name}</Title>
    {level && <Card>
      <Text type="secondary">سطح فعلی شما</Text>
      <Title level={3} className="!mb-3 !mt-1">{level.label}</Title>
      {level.next && <>
        <Text strong>مانده تا {level.next.name}</Text>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {[`${portalAmount(level.next.purchases)} خرید`, portalAmount(level.next.spend, currency), `${portalAmount(level.next.days)} روز آشنایی`].map((value) => <Card key={value} size="small"><Text strong>{value}</Text></Card>)}
        </div>
        {level.next.requiresPurchase && <p className="mt-2">با خرید واجد شرایط بعدی، سطح شما دوباره بررسی می‌شود.</p>}
      </>}
      {level.dueAt && <p className="mb-0 mt-3">مهلت حفظ سطح فعلی {portalDate(level.dueAt)}</p>}
      <Link className="mt-2 inline-flex min-h-11 items-center" to={`${root}/levels`}>تاریخچهٔ سطح</Link>
    </Card>}
    {home.club && <section aria-labelledby="portal-home-rewards">
      <div className="flex items-center justify-between gap-3"><Title id="portal-home-rewards" level={4} className="!mb-0">پاداش‌های قابل استفاده</Title><Link className="inline-flex min-h-11 items-center" to={`${root}/rewards`}>همهٔ پاداش‌ها</Link></div>
      <CustomerPortalAwards awards={home.rewards || []} currency={currency} />
    </section>}
  </div>;
}

function PortalPagedList<T>({ call, action, data, children }: {
  call: CustomerPortalCall; action: string; data?: Record<string, unknown>; children: (items: T[]) => React.ReactNode;
}) {
  const [page, setPage] = useState(0);
  const result = usePortalData<T[]>(call, action, { ...data, skip: page * 30 });
  if (result.error) return <PageError error={result.error} reload={result.reload} />;
  if (!result.data) return <LoadState />;
  return <>
    {children(result.data.slice(0, 30))}
    <Space className="mt-3">
      {page > 0 && <Button className="min-h-11" onClick={() => setPage(page - 1)}>قبلی</Button>}
      {result.data.length > 30 && <Button className="min-h-11" onClick={() => setPage(page + 1)}>بعدی</Button>}
    </Space>
  </>;
}

function PortalInvoiceDetail({ call, id }: { call: CustomerPortalCall; id: string }) {
  const result = usePortalData<{ code: string; allowFiles: boolean }>(call, 'invoice', { id });
  if (result.error) return <PageError error={result.error} reload={result.reload} />;
  if (!result.data) return <LoadState />;
  return <Suspense fallback={<LoadState />}><InvoicePublicPage portalCode={result.data.code} allowPortalFiles={result.data.allowFiles} /></Suspense>;
}

function PortalSurveyDetail({ call, id, root }: { call: CustomerPortalCall; id: string; root: string }) {
  const load = useCallback(() => call<Record<string, unknown>>('survey', { id }), [call, id]);
  const submit = useCallback((values: Record<string, unknown>) => call('surveySubmit', { id, values }), [call, id]);
  return <Suspense fallback={<LoadState />}><InquiryForm portalSurvey={{ load, submit, backUrl: `${root}/surveys` }} /></Suspense>;
}

function PortalTickets({ call, root }: { call: CustomerPortalCall; root: string }) {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = useRef<string>();
  return <div className="space-y-3">
    <div className="flex items-center justify-between"><Title level={2} className="!mb-0">تیکت‌های من</Title><Button className="min-h-11" type="primary" onClick={() => setOpen(!open)}>{open ? 'بستن فرم' : 'تیکت جدید'}</Button></div>
    {open && <Card><Form layout="vertical" onFinish={async (values) => {
      setBusy(true);
      try {
        request.current ||= crypto.randomUUID();
        const result = await call<{ id: string }>('ticketCreate', { ...values, requestId: request.current });
        navigate(`${root}/tickets/${result.id}`);
      } catch (error) { message.error(error instanceof Error ? error.message : 'ثبت تیکت ناموفق بود.'); }
      finally { setBusy(false); }
    }}>
      <Form.Item name="subject" label="موضوع" rules={[{ required: true, whitespace: true, min: 3, max: 180 }]}><Input maxLength={180} /></Form.Item>
      <Form.Item name="body" label="متن درخواست" rules={[{ required: true, whitespace: true, max: 8000 }]}><Input.TextArea rows={4} maxLength={8000} /></Form.Item>
      <Button className="min-h-11" type="primary" htmlType="submit" loading={busy}>ثبت تیکت</Button>
    </Form></Card>}
    <PortalPagedList<PortalTicket> call={call} action="tickets">{(items) => <Card><List dataSource={items} locale={{ emptyText: 'هنوز تیکتی ثبت نشده است.' }} renderItem={(item) => <List.Item extra={<PortalTicketStatus status={item.status} />}>
      <Link className="inline-flex min-h-11 items-center" to={`${root}/tickets/${item.id}`}>{item.subject}</Link>
    </List.Item>} /></Card>}</PortalPagedList>
  </div>;
}

function PortalTicketDetail({ call, id }: { call: CustomerPortalCall; id: string }) {
  const result = usePortalData<Ticket>(call, 'ticket', { id });
  if (result.error) return <PageError error={result.error} reload={result.reload} />;
  if (!result.data) return <LoadState />;
  return <CustomerPortalTicketThread ticket={result.data} messages={result.data.messages} onReply={async (body, requestId) => {
    await call('ticketReply', { id, body, requestId });
    result.reload();
  }} />;
}

function PortalContent({ root, home, call, currency }: { root: string; home: Home; call: CustomerPortalCall; currency?: string }) {
  const params = useParams();
  const [search] = useSearchParams();
  const [section, id] = (params['*'] || '').split('/');
  const showHistory = search.get('scope') === 'history';
  if (!section) return <PortalHome home={home} root={root} currency={currency} />;
  if (section === 'rewards' && home.club) return <div className="space-y-3">
    <Title level={2} className="!mb-0">{id ? 'پاداش‌های این تغییر سطح' : 'پاداش‌های من'}</Title>
    {id ? <Link className="inline-flex min-h-11 items-center" to={`${root}/levels`}>بازگشت به تاریخچهٔ سطح</Link> :
      <Space wrap><Link className="inline-flex min-h-11 items-center" aria-current={!showHistory ? 'page' : undefined} to={`${root}/rewards`}>قابل استفاده</Link><Link className="inline-flex min-h-11 items-center" aria-current={showHistory ? 'page' : undefined} to={`${root}/rewards?scope=history`}>سوابق</Link></Space>}
    <PortalPagedList<PortalAward> key={`${id}:${showHistory}`} call={call} action="rewards" data={{ id, scope: showHistory ? 'history' : 'available' }}>
      {(awards) => <CustomerPortalAwards awards={awards} currency={currency} />}
    </PortalPagedList>
  </div>;
  if (section === 'levels' && home.club) return <><Title level={2}>تاریخچهٔ سطح</Title><PortalPagedList<LevelChange> call={call} action="levels">
    {(items) => <Card><List dataSource={items} locale={{ emptyText: 'تغییری در سطح شما ثبت نشده است.' }} renderItem={(item) => <List.Item>
      <List.Item.Meta title={`${item.from} ← ${item.to}`} description={portalDate(item.date)} />
      {item.rewards > 0 && <Link className="inline-flex min-h-11 items-center" to={`${root}/rewards/${item.id}`}>{portalAmount(item.rewards)} پاداش</Link>}
    </List.Item>} /></Card>}
  </PortalPagedList></>;
  if (section === 'invoices' && home.invoices) return id ? <><Link to={`${root}/invoices`}>بازگشت به فاکتورها</Link><PortalInvoiceDetail call={call} id={id} /></> : <>
    <Title level={2}>فاکتورهای من</Title><PortalPagedList<Invoice> call={call} action="invoices">
      {(items) => <Card><List dataSource={items} locale={{ emptyText: 'فاکتوری برای نمایش وجود ندارد.' }} renderItem={(item) => <List.Item>
        <List.Item.Meta title={<Link className="inline-flex min-h-11 items-center" to={`${root}/invoices/${item.id}`}>{item.title || item.code || 'فاکتور فروش'}</Link>}
          description={<>{portalDate(item.date)} · مبلغ {portalAmount(item.amount, currency)} · مانده {portalAmount(item.remaining, currency)}</>} />
      </List.Item>} /></Card>}
    </PortalPagedList>
  </>;
  if (section === 'surveys' && home.surveys) return id ? <PortalSurveyDetail call={call} id={id} root={root} /> : <>
    <Title level={2}>نظرسنجی‌ها</Title><PortalPagedList<Survey> call={call} action="surveys">{(items) => <Card><List dataSource={items}
      locale={{ emptyText: 'نظرسنجی‌ای برای شما در دسترس نیست.' }} renderItem={(item) => <List.Item extra={item.answeredAt ? <Tag color="green">پاسخ ثبت شد</Tag> : <Link to={`${root}/surveys/${item.id}`} className="inline-flex min-h-11 items-center">پاسخ به فرم</Link>}>
        <List.Item.Meta title={item.title} description={item.targetTitle} />
      </List.Item>} /></Card>}</PortalPagedList>
  </>;
  if (section === 'tickets' && home.tickets) return id ? <><Link to={`${root}/tickets`}>بازگشت به تیکت‌ها</Link><PortalTicketDetail call={call} id={id} /></> : <PortalTickets call={call} root={root} />;
  return <Empty description="این بخش در دسترس نیست."><Link to={root}>بازگشت به خانه</Link></Empty>;
}

function CustomerPortal({ slug }: { slug: string }) {
  const [session, setSession] = useState(() => getCustomerPortalSession(slug));
  const [home, setHome] = useState<Home>();
  const [homeError, setHomeError] = useState('');
  const dark = usePublicTimeTheme();
  const { token } = theme.useToken();
  const root = `/portal/${slug}`;
  const setPortalSession = useCallback((value: string) => {
    saveCustomerPortalSession(slug, value);
    setSession(value);
    setHome(undefined);
    setHomeError('');
  }, [slug]);
  const call = useCallback<CustomerPortalCall>(async (action, data) => {
    try { return await callCustomerPortal(slug, session, action, data); }
    catch (error) {
      if (error instanceof CustomerPortalError && error.code === 'session_required') setPortalSession('');
      throw error;
    }
  }, [session, setPortalSession, slug]);
  const callPublic = useCallback<CustomerPortalCall>((action, data) => callCustomerPortal(slug, '', action, data), [slug]);
  const brand = usePortalData<Brand>(callPublic, 'brand');
  const loadHome = useCallback(() => {
    let active = true;
    if (session) void call<Home>('home').then((value) => { if (active) setHome(value); }).catch((error) => {
      if (active) setHomeError(error instanceof Error ? error.message : 'بارگیری پنل ناموفق بود.');
    });
    return () => { active = false; };
  }, [call, session]);
  useEffect(loadHome, [loadHome]);
  const palette = BRAND_PALETTE_PRESETS[brand.data?.palette as keyof typeof BRAND_PALETTE_PRESETS]?.palette || DEFAULT_BRANDING.palette;
  const colorPrimary = /^#[a-f\d]{6}$/i.test(brand.data?.primary || '') ? brand.data?.primary : palette.primary;
  const nav = [
    { text: 'خانه', link: root, icon: HomeOutlined, show: true },
    { text: 'پاداش‌ها', link: `${root}/rewards`, icon: GiftOutlined, show: home?.club },
    { text: 'فاکتورها', link: `${root}/invoices`, icon: FileTextOutlined, show: home?.invoices },
    { text: 'نظرسنجی‌ها', link: `${root}/surveys`, icon: FormOutlined, show: home?.surveys },
    { text: 'تیکت‌ها', link: `${root}/tickets`, icon: MessageOutlined, show: home?.tickets },
  ];
  return <ConfigProvider theme={{ algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm, token: { colorPrimary } }}>
    <main className={`min-h-screen px-4 pb-10 ${dark ? 'dark' : ''}`} dir="rtl" style={{ background: dark ? palette.darkBg : token.colorBgLayout, color: dark ? '#f3f4f6' : token.colorText }}>
      <Helmet><title>{brand.data?.title || 'پنل مشتریان'}</title><meta name="robots" content="noindex, nofollow" /><meta name="referrer" content="no-referrer" /></Helmet>
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between gap-2 py-4">
          <Link className="inline-flex min-h-11 items-center gap-2 font-bold" to={root}>
            {brand.data?.logo && <img className="h-10 w-10 rounded-lg object-contain" src={normalizePublicAssetUrl(brand.data.logo) || undefined} alt="" />}{brand.data?.title || 'پنل مشتریان'}
          </Link>
          {session && <Button className="min-h-11" onClick={() => { void call('logout').catch(() => undefined); setPortalSession(''); }}>خروج</Button>}
        </header>
        {brand.error ? <PageError error={brand.error} reload={brand.reload} /> : !brand.data ? <LoadState /> : !session ? <PortalLogin call={callPublic} onLogin={setPortalSession} /> :
          homeError ? <PageError error={homeError} reload={() => { setHomeError(''); loadHome(); }} /> : !home ? <LoadState /> : <>
            <nav aria-label="بخش‌های پنل" className="mb-5 flex flex-wrap gap-2 border-b pb-2">
              {nav.filter(({ show }) => show).map(({ text, link, icon: Icon }) => <NavLink key={link} to={link} end={link === root}
                className={({ isActive }) => `inline-flex min-h-11 items-center gap-2 rounded-lg px-3 ${isActive ? 'bg-black/5 font-semibold dark:bg-white/10' : 'hover:bg-black/5 dark:hover:bg-white/5'}`}><Icon />{text}</NavLink>)}
            </nav>
            <PortalContent key={session} root={root} call={call} home={home} currency={brand.data.currency} />
          </>}
      </div>
    </main>
  </ConfigProvider>;
}

export default function CustomerPortalPage() {
  const slug = (useParams().orgSlug || '').toLowerCase();
  return <App><CustomerPortal key={slug} slug={slug} /></App>;
}
