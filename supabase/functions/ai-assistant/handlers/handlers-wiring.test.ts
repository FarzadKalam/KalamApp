// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createAgentConfigHandlers } from './agent-config';
import { createThreadsAndMemoryHandlers } from './threads-and-memory';
import { createKnowledgeAndIndexingHandlers } from './knowledge-and-indexing';
import { createStaffBotAndBackgroundHandlers } from './staff-bot-and-background';
import { createSiteContentHandlers } from './site-content';

describe('ai-assistant modular handler factories', () => {
  it('constructs all 5 handler modules cleanly and exposes expected actions', () => {
    const noop = () => undefined;
    const baseDeps = new Proxy({}, { get: () => noop });

    const agentConfig = createAgentConfigHandlers(baseDeps);
    expect(Object.keys(agentConfig)).toEqual([
      'handleGetAgentsWorkspaceOverview',
      'handleSaveOrgAgentConfig',
      'handleSaveAgentMemberPermissions',
      'handleListWaitingApprovals',
      'handleResolveWaitingApproval',
      'handleStartAgentOnboardingQa',
      'handleSubmitAgentOnboardingQa',
    ]);

    const threadsAndMemory = createThreadsAndMemoryHandlers(baseDeps);
    expect(Object.keys(threadsAndMemory)).toEqual([
      'handleListUserMemories',
      'handleSaveUserMemory',
      'handleDeleteUserMemory',
      'handleGetThread',
      'handleListThreads',
      'handleRenameThread',
      'handleArchiveThread',
      'handleDeleteConversationMessage',
      'handleToggleThreadPin',
      'handleShareThread',
      'handleDeleteThread',
      'handleCompressThreadContext',
    ]);

    const knowledgeAndIndexing = createKnowledgeAndIndexingHandlers(baseDeps);
    expect(Object.keys(knowledgeAndIndexing)).toEqual([
      'handleEmbedDocumentChunks',
      'handleRebuildInstructionAiContext',
      'handleRebuildJobDescriptionAiContext',
      'handleAnalyzeMbtiAssessment',
      'handleProposeNote',
    ]);

    const staffBotAndBackground = createStaffBotAndBackgroundHandlers(baseDeps);
    expect(Object.keys(staffBotAndBackground)).toEqual([
      'handleCreateStaffBotBindToken',
      'handleVerifyStaffBotOtp',
      'handleListAgentMessages',
      'handleReplyAgentMessage',
      'handleStaffBotAgentTurn',
      'handleReadWorkflowAiRecord',
      'handleRunAgentTask',
      'handleRunBackgroundAgents',
    ]);

    const siteContent = createSiteContentHandlers(baseDeps);
    expect(Object.keys(siteContent)).toEqual([
      'handleListProductSiteContentCandidates',
      'handleSuggestProductSiteContent',
      'handleBulkGenerateProductSiteContent',
    ]);
  });
});
