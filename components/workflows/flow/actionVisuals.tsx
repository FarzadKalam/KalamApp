import React from 'react';
import {
  ApartmentOutlined,
  AuditOutlined,
  BranchesOutlined,
  CopyOutlined,
  EditOutlined,
  FileTextOutlined,
  ForwardOutlined,
  LinkOutlined,
  LockOutlined,
  MailOutlined,
  MessageOutlined,
  NodeIndexOutlined,
  NotificationOutlined,
  PlayCircleOutlined,
  PlusSquareOutlined,
  RobotOutlined,
  SendOutlined,
  ThunderboltOutlined,
  WhatsAppOutlined,
} from '@ant-design/icons';
import { WorkflowActionType } from '../../../utils/workflowTypes';

export type ActionVisual = {
  icon: React.ReactNode;
  accentColor: string;
  categoryLabel: string;
};

const ACTION_VISUALS: Partial<Record<WorkflowActionType, ActionVisual>> = {
  send_message: { icon: <SendOutlined />, accentColor: '#2563eb', categoryLabel: 'پیام‌رسانی' },
  send_note: { icon: <FileTextOutlined />, accentColor: '#0ea5e9', categoryLabel: 'پیام‌رسانی' },
  send_note_sms: { icon: <FileTextOutlined />, accentColor: '#0284c7', categoryLabel: 'پیام‌رسانی' },
  send_web_form_link: { icon: <LinkOutlined />, accentColor: '#14b8a6', categoryLabel: 'پیام‌رسانی' },
  send_sms: { icon: <MessageOutlined />, accentColor: '#22c55e', categoryLabel: 'پیام‌رسانی' },
  send_instagram_message: { icon: <SendOutlined />, accentColor: '#ec4899', categoryLabel: 'اینستاگرام' },
  reply_instagram_comment: { icon: <MessageOutlined />, accentColor: '#f97316', categoryLabel: 'اینستاگرام' },
  send_whatsapp_message: { icon: <WhatsAppOutlined />, accentColor: '#16a34a', categoryLabel: 'واتساپ' },
  send_email: { icon: <MailOutlined />, accentColor: '#ea580c', categoryLabel: 'ایمیل' },
  run_ai_prompt: { icon: <RobotOutlined />, accentColor: '#7c3aed', categoryLabel: 'AI Agent' },
  run_agent_task: { icon: <RobotOutlined />, accentColor: '#7c3aed', categoryLabel: 'AI Agent' },
  send_bot_message: { icon: <SendOutlined />, accentColor: '#3b82f6', categoryLabel: 'بات' },
  send_telegram_bot: { icon: <SendOutlined />, accentColor: '#64748b', categoryLabel: 'بات' },
  send_bale_bot: { icon: <SendOutlined />, accentColor: '#64748b', categoryLabel: 'بات' },
  send_rubika_bot: { icon: <SendOutlined />, accentColor: '#64748b', categoryLabel: 'بات' },
  update_record: { icon: <EditOutlined />, accentColor: '#ca8a04', categoryLabel: 'رکورد' },
  lock_record: { icon: <LockOutlined />, accentColor: '#dc2626', categoryLabel: 'امنیت' },
  request_approval: { icon: <AuditOutlined />, accentColor: '#d97706', categoryLabel: 'تاییدیه' },
  condition_branch: { icon: <BranchesOutlined />, accentColor: '#f59e0b', categoryLabel: 'شرط IF/Else' },
  switch_branch: { icon: <ApartmentOutlined />, accentColor: '#0284c7', categoryLabel: 'چندمسیره' },
  execute_workflow: { icon: <ThunderboltOutlined />, accentColor: '#4f46e5', categoryLabel: 'گردش کار' },
  send_to_next_stages: { icon: <ForwardOutlined />, accentColor: '#06b6d4', categoryLabel: 'فرآیند' },
  send_to_specific_stage: { icon: <ForwardOutlined />, accentColor: '#0891b2', categoryLabel: 'فرآیند' },
  create_standalone_record: { icon: <PlusSquareOutlined />, accentColor: '#65a30d', categoryLabel: 'رکورد' },
  create_related_record: { icon: <NodeIndexOutlined />, accentColor: '#10b981', categoryLabel: 'رکورد' },
  update_related_record: { icon: <NodeIndexOutlined />, accentColor: '#0ea5e9', categoryLabel: 'رکورد' },
  copy_process_template: { icon: <CopyOutlined />, accentColor: '#a855f7', categoryLabel: 'فرآیند' },
  execute_process: { icon: <PlayCircleOutlined />, accentColor: '#ec4899', categoryLabel: 'فرآیند' },
  activate_next_process_stage: { icon: <PlayCircleOutlined />, accentColor: '#0ea5e9', categoryLabel: 'فرآیند' },
  activate_specific_process_stage: { icon: <PlayCircleOutlined />, accentColor: '#0284c7', categoryLabel: 'فرآیند' },
  publish_story: { icon: <NotificationOutlined />, accentColor: '#f43f5e', categoryLabel: 'استوری' },
};

const DEFAULT_ACTION_VISUAL: ActionVisual = {
  icon: <PlayCircleOutlined />,
  accentColor: '#94a3b8',
  categoryLabel: 'اقدام',
};

export const getActionVisual = (type: WorkflowActionType | string): ActionVisual =>
  ACTION_VISUALS[String(type || '').trim() as WorkflowActionType] || DEFAULT_ACTION_VISUAL;
