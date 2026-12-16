import React, { useRef, useState } from 'react';
import { Button, Modal } from 'antd';
import { FileTextOutlined, SaveOutlined } from '@ant-design/icons';
import { getAgentDefinition, type AgentKey, type AgentToneStyle } from '../../utils/aiAgentCatalog';
import AiAgentInstructionsPanel from './AiAgentInstructionsPanel';
import type { DashboardAgentModalItem } from '../dashboard/DashboardAgentDetailModal';

type AiAgentOnboardingWizardProps = {
  open: boolean;
  agentKey: AgentKey | null;
  canEdit?: boolean;
  planFeatures?: Record<string, any> | null;
  agentMeta?: Partial<DashboardAgentModalItem> | null;
  onClose: () => void;
  onCompleted?: (result: { agentKey: AgentKey; policyJson: Record<string, any>; summaryFa?: string }) => void | Promise<void>;
  onOpenChatPage?: (agentKey: AgentKey, toneStyle?: AgentToneStyle, initialPrompt?: string) => void;
};

export const AiAgentInstructionsModal: React.FC<AiAgentOnboardingWizardProps> = ({
  open,
  agentKey,
  canEdit = true,
  planFeatures,
  agentMeta,
  onClose,
  onCompleted,
  onOpenChatPage,
}) => {
  const agentDef = getAgentDefinition(agentKey);
  const [saveState, setSaveState] = useState<{ saving: boolean; dirty: boolean }>({ saving: false, dirty: false });
  const saveFnRef = useRef<(() => Promise<void>) | null>(null);

  return (
    <Modal
      open={open}
      onCancel={onClose}
      width={840}
      destroyOnHidden
      title={(
        <div className="flex flex-wrap items-center gap-2" dir="rtl">
          <FileTextOutlined style={{ color: agentDef?.badgeColor || undefined }} />
          <span>دستورات ایجنت: {agentDef?.titleFa || 'ایجنت هوشمند'}</span>
        </div>
      )}
      footer={
        agentKey ? (
          <div className="flex items-center justify-end gap-2" dir="rtl">
            <Button onClick={onClose}>بستن</Button>
            {canEdit ? (
              <Button
                type="primary"
                icon={<SaveOutlined />}
                loading={saveState.saving}
                onClick={() => void saveFnRef.current?.()}
              >
                ثبت و اعمال دستورات ایجنت
              </Button>
            ) : null}
          </div>
        ) : null
      }
    >
      {agentKey ? (
        <AiAgentInstructionsPanel
          agentKey={agentKey}
          canEdit={canEdit}
          planFeatures={planFeatures}
          agentMeta={agentMeta}
          showHeroCard
          hideBottomSaveButton
          onOpenChatPage={onOpenChatPage}
          onSaveStateChange={({ saving, dirty, save }) => {
            saveFnRef.current = save;
            setSaveState((prev) => (prev.saving === saving && prev.dirty === dirty ? prev : { saving, dirty }));
          }}
          onSaved={async () => {
            await onCompleted?.({ agentKey, policyJson: {} });
          }}
        />
      ) : null}
    </Modal>
  );
};

export default AiAgentInstructionsModal;
