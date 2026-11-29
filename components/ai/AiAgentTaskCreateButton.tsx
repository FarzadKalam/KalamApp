import { Button } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import type { AgentKey } from '../../utils/aiAgentCatalog';

export default function AiAgentTaskCreateButton({ agentKey }: { agentKey: AgentKey }) {
  const navigate = useNavigate();
  return <Button size="small" type="primary" ghost icon={<PlusOutlined />}
    onClick={() => navigate(`/ai?agent=${agentKey}`, { state: {
      forceNewThread: true,
      aiInitialCapabilities: ['agent_task'],
      aiInitialPrompt: 'یک گزارش تجمیعی می‌خواهم. نتیجه را فقط در همین گفتگو بفرست. موضوع و زمان بررسی: ',
      aiAutoSubmitInitial: false,
    } })}>
    تعریف کار در گفتگو
  </Button>;
}
