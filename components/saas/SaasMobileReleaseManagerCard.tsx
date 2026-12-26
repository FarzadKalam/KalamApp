import React, { useCallback, useEffect, useState } from 'react';
import { App, Button, Card, Form, Input, Space, Tag, Typography } from 'antd';
import { AndroidOutlined, CloudUploadOutlined } from '@ant-design/icons';
import { supabase } from '../../supabaseClient';
import { toFaErrorMessage } from '../../utils/errorMessageFa';

const { Text } = Typography;

type ReleaseFormValues = {
  version: string;
  min_required_version?: string;
  download_url: string;
  release_notes?: string;
};

const SaasMobileReleaseManagerCard: React.FC = () => {
  const { message } = App.useApp();
  const [form] = Form.useForm<ReleaseFormValues>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeVersion, setActiveVersion] = useState<string | null>(null);
  const [publishedAt, setPublishedAt] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.rpc('get_current_mobile_app_release', {
        p_platform: 'android',
      });
      if (error) throw error;
      const release = data?.release;
      if (release) {
        setActiveVersion(release.version || null);
        setPublishedAt(release.published_at || null);
        form.setFieldsValue({
          version: release.version || '',
          min_required_version: release.min_required_version || '',
          download_url: release.download_url || '',
          release_notes: release.release_notes || '',
        });
      }
    } catch {
      // ignore if migration not yet applied
    } finally {
      setLoading(false);
    }
  }, [form]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (values: ReleaseFormValues) => {
    setSaving(true);
    try {
      const { data, error } = await supabase.rpc('admin_save_mobile_app_release', {
        p_platform: 'android',
        p_version: String(values.version || '').trim(),
        p_download_url: String(values.download_url || '').trim(),
        p_min_required_version: values.min_required_version ? String(values.min_required_version).trim() : null,
        p_release_notes: values.release_notes ? String(values.release_notes).trim() : null,
      });
      if (error) throw error;
      setActiveVersion(String(data?.version || values.version));
      setPublishedAt(String(data?.published_at || new Date().toISOString()));
      message.success('نسخهٔ جدید اپلیکیشن اندروید با موفقیت منتشر شد.');
    } catch (error) {
      message.error(toFaErrorMessage(error as any, 'ذخیرهٔ نسخهٔ اپلیکیشن اندروید ناموفق بود.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card
      className="rounded-2xl"
      loading={loading}
      title={
        <Space>
          <AndroidOutlined className="text-emerald-600" />
          <span>مدیریت نسخهٔ اپلیکیشن اندروید</span>
          {activeVersion ? <Tag color="green">نسخه فعال: {activeVersion}</Tag> : <Tag>هنوز منتشر نشده</Tag>}
        </Space>
      }
      extra={
        publishedAt ? (
          <Text type="secondary" className="text-xs">
            آخرین انتشار: {new Date(publishedAt).toLocaleDateString('fa-IR')}
          </Text>
        ) : null
      }
    >
      <Form form={form} layout="vertical" onFinish={(vals) => void handleSave(vals)}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Form.Item
            name="version"
            label="شماره نسخه جدید"
            rules={[{ required: true, message: 'شماره نسخه را وارد کنید.' }]}
          >
            <Input placeholder="مثلاً 4.47.0" dir="ltr" />
          </Form.Item>
          <Form.Item
            name="min_required_version"
            label="حداقل نسخه الزامی (اختیاری)"
          >
            <Input placeholder="مثلاً 4.46.0" dir="ltr" />
          </Form.Item>
          <Form.Item
            name="download_url"
            label="لینک مستقیم دانلود APK"
            rules={[
              { required: true, message: 'نشانی دانلود الزامی است.' },
              { pattern: /^https?:\/\//i, message: 'باید با http:// یا https:// شروع شود.' },
            ]}
          >
            <Input placeholder="https://app.tazesystem.ir/downloads/tazesystem.apk" dir="ltr" />
          </Form.Item>
        </div>
        <Form.Item name="release_notes" label="توضیحات این نسخه (نمایش در تنظیمات و اعلان به‌روزرسانی)">
          <Input.TextArea rows={2} placeholder="مثلاً: بهبود نوتیفیکیشن‌های آنی، پایداری تماس صوتی و افزودن اشتراک‌گذاری بومی." />
        </Form.Item>
        <Button type="primary" htmlType="submit" icon={<CloudUploadOutlined />} loading={saving}>
          انتشار نسخهٔ جدید اپلیکیشن
        </Button>
      </Form>
    </Card>
  );
};

export default SaasMobileReleaseManagerCard;
