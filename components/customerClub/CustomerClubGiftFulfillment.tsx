import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { App, Button, Card, Empty, List, Popconfirm, Spin } from 'antd';
import { useSelect } from '@refinedev/antd';
import AdaptiveSelectField from '../AdaptiveSelectField';
import { supabase } from '../../supabaseClient';
import { getRecordTitle } from '../../utils/recordTitle';
import { customerModule } from '../../modules/customerConfig';
import { safeJalaliFormat } from '../../utils/persianNumberFormatter';
import { toFaErrorMessage } from '../../utils/errorMessageFa';

type Gift = { id: string; title: string; expiresAt?: string; instructions: string };

export default function CustomerClubGiftFulfillment({ canEdit }: { canEdit: boolean }) {
  const { message } = App.useApp();
  const [params] = useSearchParams();
  const [customerId, setCustomerId] = useState(params.get('customer') || '');
  const [gifts, setGifts] = useState<Gift[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyGift, setBusyGift] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [page, setPage] = useState(0);
  const { selectProps } = useSelect({
    resource: 'customers', defaultValue: customerId || undefined,
    optionLabel: (record) => getRecordTitle(record, customerModule), optionValue: 'id',
    pagination: { current: 1, pageSize: 20 },
    onSearch: (value) => [{ field: 'full_name', operator: 'contains', value }],
    queryOptions: { enabled: canEdit },
  });

  useEffect(() => {
    if (!customerId || !canEdit) return;
    let active = true;
    setLoading(true);
    setGifts([]);
    void supabase.rpc('get_customer_club_gift_awards', { p_customer_id: customerId, p_skip: page * 30 })
      .then(({ data, error }) => {
        if (!active) return;
        if (error) message.error(toFaErrorMessage(error, 'بارگیری هدیه‌ها ناموفق بود.'));
        else setGifts(data || []);
        setLoading(false);
      });
    return () => { active = false; };
  }, [customerId, canEdit, page, refresh, message]);

  async function fulfill(gift: Gift) {
    setBusyGift(gift.id);
    try {
      const { error } = await supabase.rpc('fulfill_customer_club_gift', { p_award_id: gift.id });
      if (error) throw error;
      message.success('تحویل هدیه ثبت شد.');
      setRefresh((value) => value + 1);
    } catch (error) {
      message.error(toFaErrorMessage(error, 'ثبت تحویل هدیه ناموفق بود.'));
    } finally {
      setBusyGift('');
    }
  }

  if (!canEdit) return <Empty description="ثبت تحویل هدیه به مجوز ویرایش باشگاه نیاز دارد." />;
  return (
    <Card title="هدیه‌های آمادهٔ تحویل">
      <AdaptiveSelectField options={selectProps.options} showSearch filterOption={false} onSearch={selectProps.onSearch}
        value={customerId || undefined} allowClear placeholder="جست‌وجو و انتخاب مشتری" onChange={(value) => {
          setCustomerId(String(value || ''));
          setPage(0);
        }} />
      {customerId && (loading ? <div className="p-5 text-center"><Spin /></div> : <>
        <List dataSource={gifts.slice(0, 30)} locale={{ emptyText: 'هدیهٔ آمادهٔ تحویلی برای این مشتری وجود ندارد.' }} renderItem={(gift) => (
          <List.Item actions={[<Popconfirm key="deliver" title="تحویل این هدیه ثبت شود؟" okText="ثبت تحویل" cancelText="انصراف" onConfirm={() => fulfill(gift)}>
            <Button type="primary" loading={busyGift === gift.id}>ثبت تحویل</Button>
          </Popconfirm>]}>
            <List.Item.Meta title={gift.title} description={gift.instructions} />
            {gift.expiresAt && <span>{safeJalaliFormat(gift.expiresAt, 'YYYY/MM/DD')}</span>}
          </List.Item>
        )} />
        <div className="flex gap-2">
          {page > 0 && <Button onClick={() => setPage(page - 1)}>قبلی</Button>}
          {gifts.length > 30 && <Button onClick={() => setPage(page + 1)}>بعدی</Button>}
        </div>
      </>)}
    </Card>
  );
}
