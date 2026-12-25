import React, { useEffect, useState } from 'react';
import { Alert, App, Input, Modal } from 'antd';
import TagInput from '../TagInput';
import { REPORT_ARCHIVE_MODULE_ID, type ReportSnapshotTag } from '../../utils/reportArchive';

type Props = {
  open: boolean;
  defaultName: string;
  saving?: boolean;
  onCancel: () => void;
  onSubmit: (values: { name: string; description: string; tags: ReportSnapshotTag[] }) => Promise<void> | void;
};

const SaveReportSnapshotModal: React.FC<Props> = ({
  open,
  defaultName,
  saving = false,
  onCancel,
  onSubmit,
}) => {
  const { message } = App.useApp();
  const [name, setName] = useState(defaultName);
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState<ReportSnapshotTag[]>([]);

  useEffect(() => {
    if (open) {
      setName(defaultName);
      setDescription('');
      setTags([]);
    }
  }, [defaultName, open]);

  const handleOk = async () => {
    if (!name.trim()) {
      message.error('نام نسخهٔ گزارش را وارد کنید.');
      return;
    }
    await onSubmit({ name: name.trim(), description: description.trim(), tags });
  };

  return (
    <Modal
      open={open}
      title="ذخیرهٔ نتایج این گزارش در آرشیو"
      okText="ذخیره در آرشیو"
      cancelText="انصراف"
      confirmLoading={saving}
      onOk={() => void handleOk()}
      onCancel={onCancel}
      zIndex={1100}
      destroyOnHidden
    >
      <div className="space-y-4 pt-2">
        <Alert
          type="info"
          showIcon
          message="این نسخه به‌صورت دستی ذخیره می‌شود و حذف خودکار نخواهد شد. فقط خلاصهٔ سبک و محاسبه‌شدهٔ گزارش (کارت‌های عددی، گروه‌ها و نمودارها) نگهداری می‌شود."
        />
        <div>
          <div className="mb-1.5 text-sm font-bold">نام نسخهٔ گزارش</div>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="مثال: گزارش فروش پایان آذر"
            maxLength={140}
          />
        </div>
        <div>
          <div className="mb-1.5 text-sm font-bold">توضیحات</div>
          <Input.TextArea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="توضیح کوتاه یا دلیل ذخیرهٔ این نتیجه"
            maxLength={600}
          />
        </div>
        <div>
          <div className="mb-1.5 text-sm font-bold">برچسب‌ها</div>
          <TagInput
            moduleId={REPORT_ARCHIVE_MODULE_ID}
            initialTags={tags}
            onChange={(next) => setTags(Array.isArray(next) ? next : [])}
          />
        </div>
      </div>
    </Modal>
  );
};

export default SaveReportSnapshotModal;
