import type { ModuleDefinition } from '../types';
import type { PermissionAvailability } from '../hooks/usePermissionAvailability';
import { canModuleAction } from './fieldAccess';
import { isSaasAdminModuleId, type PermissionMap } from './permissions';
import { normalizePersianSearchText } from './persianSearchText';

export const DASHBOARD_QUICK_ADD_PAGE_SIZE = 8;

export type DashboardQuickAddModule = {
  moduleId: string;
  title: string;
  createLabel: string;
  searchText: string;
};

type CreationActivity = { module_id: string; record_id: string };

const extraFeatures: Record<string, string> = {
  content_calendars: 'content_calendar',
  reservations: 'reservations',
  reservation_resources: 'reservations',
  billboard_status_changes: 'billboard_status_management',
};

export const rankDashboardCreateModules = ({
  modules, permissions, availability, activity, preferredModuleIds,
}: {
  modules: Record<string, ModuleDefinition>;
  permissions: PermissionMap;
  availability: PermissionAvailability;
  activity: CreationActivity[];
  preferredModuleIds: string[];
}): DashboardQuickAddModule[] => {
  const usage = new Map<string, { count: number; lastIndex: number }>();
  const records = new Set<string>();
  activity.forEach(({ module_id, record_id }, index) => {
    const key = `${module_id}:${record_id}`;
    if (records.has(key)) return;
    records.add(key);
    const previous = usage.get(module_id);
    usage.set(module_id, { count: (previous?.count || 0) + 1, lastIndex: previous?.lastIndex ?? index });
  });
  const order = new Map(preferredModuleIds.map((id, index) => [id, index]));
  return Object.values(modules)
    .filter((module) => {
      if (module.disableCreate || isSaasAdminModuleId(module.id) || availability.modules[module.id] !== true
        || !canModuleAction(permissions[module.id], 'create')) return false;
      const feature = extraFeatures[module.id];
      return (!feature || availability.features[feature] === true)
        && (module.id !== 'billboard_status_changes' || availability.modules.billboards === true);
    })
    .map((module) => {
      const title = module.titles.fa;
      const createLabel = module.dashboard?.quickCreateLabel || `ایجاد ${module.titles.faSingular || title}`;
      return {
        moduleId: module.id,
        title,
        createLabel,
        searchText: normalizePersianSearchText([
          title, module.titles.faSingular, createLabel, module.titles.en, module.id.replaceAll('_', ' '),
        ].join(' ')),
      };
    }).sort((left, right) => {
      const a = usage.get(left.moduleId);
      const b = usage.get(right.moduleId);
      return (b?.count || 0) - (a?.count || 0)
        || (a?.lastIndex ?? activity.length) - (b?.lastIndex ?? activity.length)
        || (order.get(left.moduleId) ?? order.size) - (order.get(right.moduleId) ?? order.size)
        || left.title.localeCompare(right.title, 'fa');
    });
};

export const searchDashboardCreateModules = (modules: DashboardQuickAddModule[], input: string) => {
  const query = normalizePersianSearchText(input);
  if (!query) return modules;
  const words = query.split(' ');
  const priority = (module: DashboardQuickAddModule) => {
    const title = normalizePersianSearchText(module.title);
    if (title === query) return 0;
    if (title.startsWith(query)) return 1;
    if (module.searchText.includes(query)) return 2;
    return 3;
  };
  return modules.filter((module) => words.every((word) => module.searchText.includes(word)))
    .sort((left, right) => priority(left) - priority(right));
};

export const getDashboardQuickAddShortcutIndex = (event: KeyboardEvent) => {
  if (event.defaultPrevented || event.repeat || event.isComposing || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return -1;
  return /^Digit[1-8]$/.test(event.code) ? Number(event.code.slice(-1)) - 1 : -1;
};
