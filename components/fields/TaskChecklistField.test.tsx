
import React, { useState } from 'react';
import { App } from 'antd';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import TaskChecklistField, { readTaskChecklist } from './TaskChecklistField';

vi.mock('../../supabaseClient', () => ({ supabase: {} }));
vi.mock('../../utils/organizationContext', () => ({ getSelectedOrganizationId: () => 'test-org' }));
vi.mock('../../utils/referenceData', () => ({
  fetchAssigneeDirectory: async () => ({ users: [{ id: 'user-1', full_name: 'کاربر نمونه' }] }),
}));
vi.mock('../AdaptiveIdentityPicker', () => ({
  default: ({ onChange }: { onChange: (id: string) => void }) => <button onClick={() => onChange('user-1')}>انتخاب کاربر نمونه</button>,
}));
vi.mock('./ChecklistPresetPicker', () => ({ default: () => null }));

function EditableChecklist() {
  const [rows, setRows] = useState(readTaskChecklist([{ id: 'initial', title: 'بررسی پرونده', checked: false }]));
  return <App><TaskChecklistField value={rows} onChange={setRows} /></App>;
}

describe('TaskChecklistField', () => {
  it('opens the compact add control and assigns from the row menu', async () => {
    render(<EditableChecklist />);
    expect(screen.queryByRole('textbox', { name: 'عنوان مورد جدید' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'افزودن مورد جدید' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'عنوان مورد جدید' }), { target: { value: 'ارسال گزارش' } });
    fireEvent.click(screen.getByRole('button', { name: 'افزودن' }));
    expect(screen.getByRole('checkbox', { name: 'ارسال گزارش' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'گزینه‌های بررسی پرونده' }));
    fireEvent.click(await screen.findByText('تعیین مسئول'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'انتخاب کاربر نمونه' }));
    expect(await screen.findByLabelText('کاربر نمونه')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'بررسی پرونده' }));
    expect((screen.getByRole('checkbox', { name: 'بررسی پرونده' }) as HTMLInputElement).checked).toBe(true);
  });
});
