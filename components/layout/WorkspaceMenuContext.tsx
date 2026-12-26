import React, { createContext, useContext } from 'react';
import type { MenuProps } from 'antd';
import { AppstoreOutlined } from '@ant-design/icons';
import { MODULES } from '../../moduleRegistry';
import { renderModuleIcon } from '../../utils/moduleIcons';

export type WorkspaceHubItem = {
  key: string;
  label: string;
  icon: React.ReactNode;
  sectionKey: string;
  sectionLabel: string;
};

export type WorkspaceHubSection = {
  key: string;
  label: string;
  icon?: React.ReactNode;
  items: WorkspaceHubItem[];
};

export type WorkspaceMenuContextValue = {
  sections: WorkspaceHubSection[];
  orgId: string | null;
  userId: string | null;
  preferredRouteKeys: string[];
  navigateToRoute: (href: string) => void;
};

const DEFAULT_VALUE: WorkspaceMenuContextValue = {
  sections: [],
  orgId: null,
  userId: null,
  preferredRouteKeys: [],
  navigateToRoute: () => undefined,
};

export const WorkspaceMenuContext = createContext<WorkspaceMenuContextValue>(DEFAULT_VALUE);

export const useWorkspaceMenuContext = () => useContext(WorkspaceMenuContext);

const resolveItemIcon = (key: string, explicitIcon?: React.ReactNode): React.ReactNode => {
  if (explicitIcon) return explicitIcon;
  const normalized = key.startsWith('/') ? key.slice(1).split('/')[0].split('?')[0] : '';
  if (normalized && MODULES[normalized]) {
    return renderModuleIcon(MODULES[normalized]);
  }
  return <AppstoreOutlined />;
};

const flattenLeafItems = (
  items: NonNullable<MenuProps['items']>,
  sectionKey: string,
  sectionLabel: string,
): WorkspaceHubItem[] => {
  const result: WorkspaceHubItem[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object' || !('key' in raw)) continue;
    const item = raw as any;
    if (item.disabled) continue;
    const key = String(item.key || '').trim();
    const label = typeof item.label === 'string' ? item.label.trim() : '';
    if (Array.isArray(item.children) && item.children.length > 0) {
      result.push(...flattenLeafItems(item.children, sectionKey, sectionLabel));
      continue;
    }
    if (!key.startsWith('/') || key === '/' || !label) continue;
    result.push({
      key,
      label,
      icon: resolveItemIcon(key, item.icon),
      sectionKey,
      sectionLabel,
    });
  }
  return result;
};

export const buildWorkspaceHubSections = (
  visibleMenuItems: NonNullable<MenuProps['items']>,
): WorkspaceHubSection[] => {
  const sections: WorkspaceHubSection[] = [];
  const standaloneItems: WorkspaceHubItem[] = [];

  for (const raw of visibleMenuItems) {
    if (!raw || typeof raw !== 'object' || !('key' in raw)) continue;
    const item = raw as any;
    if (item.disabled) continue;
    const key = String(item.key || '').trim();
    const label = typeof item.label === 'string' ? item.label.trim() : '';
    if (!key || key === '/') continue;

    if (Array.isArray(item.children) && item.children.length > 0) {
      const leafItems = flattenLeafItems(item.children, key, label || key);
      if (leafItems.length > 0) {
        sections.push({
          key,
          label: label || key,
          icon: item.icon,
          items: leafItems,
        });
      }
      continue;
    }

    if (key.startsWith('/') && label) {
      standaloneItems.push({
        key,
        label,
        icon: resolveItemIcon(key, item.icon),
        sectionKey: 'system',
        sectionLabel: 'تنظیمات و سیستم',
      });
    }
  }

  if (standaloneItems.length > 0) {
    sections.push({
      key: 'system',
      label: 'تنظیمات و سیستم',
      items: standaloneItems,
    });
  }

  return sections;
};
