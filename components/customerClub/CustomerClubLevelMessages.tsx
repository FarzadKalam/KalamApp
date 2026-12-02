import { useEffect, useState } from 'react';
import { Alert, App, Button, Collapse, Spin } from 'antd';
import { supabase } from '../../supabaseClient';
import type { ModuleField } from '../../types';
import type { CustomerClubLevel } from '../../utils/customerClubLevels';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import CustomerClubNotificationActions, { type CustomerClubNotificationConfig } from './CustomerClubNotificationActions';

type Props = { level: CustomerClubLevel; variableFields: ModuleField[] };

function LevelMessageEditor({ level, variableFields }: Props) {
  const { message } = App.useApp();
  const [saved, setSaved] = useState<CustomerClubNotificationConfig>();
  const [draft, setDraft] = useState<CustomerClubNotificationConfig>({});
  const [inherited, setInherited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let active = true;
    void supabase.rpc('get_customer_club_level_notifications').then(({ data, error }) => {
      if (!active) return;
      if (error || !data) {
        setLoadError(toFaErrorMessage(error, 'بارگیری پیام‌های سطح ناموفق بود.'));
        return;
      }
      const { by_level, promotion, downgrade } = data;
      const custom = by_level?.[level.key];
      const defaults = { ...(promotion && { promotion }), ...(downgrade && { downgrade }) };
      const value = custom ?? defaults;
      setInherited(!custom && Boolean(promotion || downgrade));
      setSaved(value);
      setDraft(value);
    });
    return () => { active = false; };
  }, [level.key]);

  async function save() {
    setSaving(true);
    try {
      const { error } = await supabase.rpc('save_customer_club_level_message_config', {
        p_level_key: level.key,
        p_notifications: draft,
        p_expected: saved,
      });
      if (error) throw error;
      setSaved(draft);
      setInherited(false);
      message.success('پیام‌های این سطح ذخیره شدند.');
    } catch (error) {
      message.error(toFaErrorMessage(error, 'ذخیرهٔ پیام‌های این سطح ناموفق بود.'));
    } finally {
      setSaving(false);
    }
  }

  if (loadError) return <Alert type="error" showIcon message={loadError} />;
  if (!saved) return <Spin size="small" aria-label="بارگیری پیام‌های سطح" />;
  return (
    <div className="space-y-3">
      {inherited && <Alert type="info" showIcon message="این سطح فعلاً از پیام‌های عمومی قبلی استفاده می‌کند. برای تنظیم اختصاصی این سطح، پیام‌ها را ذخیره کنید." />}
      <CustomerClubNotificationActions
        levelsOnly
        includePromotion={level.key !== 'normal'}
        value={draft}
        onChange={setDraft}
        variableFields={variableFields}
        disabled={saving}
      />
      <Button type="primary" loading={saving} disabled={!inherited && draft === saved} onClick={() => void save()}>
        ذخیرهٔ پیام‌های این سطح
      </Button>
    </div>
  );
}

export default function CustomerClubLevelMessages(props: Props) {
  const item = { key: 'messages', label: 'پیام‌های ورود به این سطح', children: <LevelMessageEditor {...props} /> };
  return <Collapse className="mt-4" items={[item]} />;
}
