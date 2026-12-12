import React from 'react';
import { ConfigProvider } from 'antd';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FieldLocation, FieldType } from '../../types';
import HeroSection from './HeroSection';

vi.mock('../../supabaseClient', () => ({
  supabase: {
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [], error: null }),
    })),
  },
}));

vi.mock('../AdaptiveIdentityPicker', () => ({
  default: () => <div data-testid="assignee-picker" />,
}));

vi.mock('../TagInput', () => ({
  default: ({ moduleId }: { moduleId: string }) => <div data-testid="hero-tag-input">tags:{moduleId}</div>,
}));

vi.mock('../RecordImageBox', () => ({
  default: ({ aspectRatio }: { aspectRatio?: string }) => (
    <div data-testid="hero-record-image-box" data-aspect-ratio={aspectRatio || 'default'} />
  ),
}));

describe('HeroSection', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders tags in modules without an image field and places status first', () => {
    render(
      <ConfigProvider direction="rtl">
        <MemoryRouter>
          <HeroSection
            data={{ id: 'rec-1', name: 'فاکتور نمونه', invoice_date: '2026-12-11', status: 'created', created_at: '2026-12-11T10:00:00Z', updated_at: '2026-12-11T10:00:00Z' }}
            recordTitle="فاکتور نمونه"
            moduleId="invoices"
            moduleConfig={{
              fields: [
                { key: 'name', labels: { fa: 'عنوان' }, type: FieldType.TEXT, location: FieldLocation.HEADER },
                { key: 'invoice_date', labels: { fa: 'تاریخ' }, type: FieldType.DATE, location: FieldLocation.HEADER },
                { key: 'status', labels: { fa: 'وضعیت' }, type: FieldType.STATUS, location: FieldLocation.HEADER },
              ],
            }}
            currentTags={[]}
            onTagsChange={vi.fn()}
            renderSmartField={(field) => <div data-testid={`hero-field-${field.key}`}>{field.key}</div>}
            getOptionLabel={(_f, v) => String(v || '')}
            getUserName={() => 'کاربر'}
            handleAssigneeChange={vi.fn()}
            onImageUpdate={vi.fn()}
            recordTitleFieldKey="name"
            statusFieldKey="status"
          />
        </MemoryRouter>
      </ConfigProvider>
    );

    expect(screen.queryByTestId('hero-record-image-box')).toBeNull();
    const tagInput = screen.getByTestId('hero-tag-input');
    expect(tagInput).toBeInTheDocument();
    expect(tagInput.parentElement?.className).toContain('w-full');
    expect(tagInput.parentElement?.className).toContain('lg:w-auto');

    const renderedFields = screen.getAllByTestId(/^hero-field-/);
    expect(renderedFields.map((el) => el.getAttribute('data-testid'))).toEqual([
      'hero-field-status',
      'hero-field-invoice_date',
    ]);
  });

  it('uses 3/4 aspect ratio for RecordImageBox when an image field exists', () => {
    render(
      <ConfigProvider direction="rtl">
        <MemoryRouter>
          <HeroSection
            data={{ id: 'prod-1', name: 'محصول نمونه', status: 'active' }}
            recordTitle="محصول نمونه"
            moduleId="products"
            moduleConfig={{
              fields: [
                { key: 'image_url', labels: { fa: 'تصویر' }, type: FieldType.IMAGE, location: FieldLocation.HEADER },
                { key: 'name', labels: { fa: 'نام محصول' }, type: FieldType.TEXT, location: FieldLocation.HEADER },
                { key: 'status', labels: { fa: 'وضعیت' }, type: FieldType.STATUS, location: FieldLocation.HEADER },
              ],
            }}
            currentTags={[]}
            onTagsChange={vi.fn()}
            renderSmartField={(field) => <div data-testid={`hero-field-${field.key}`}>{field.key}</div>}
            getOptionLabel={(_f, v) => String(v || '')}
            getUserName={() => 'کاربر'}
            handleAssigneeChange={vi.fn()}
            onImageUpdate={vi.fn()}
            recordTitleFieldKey="name"
            statusFieldKey="status"
          />
        </MemoryRouter>
      </ConfigProvider>
    );

    expect(screen.getByTestId('hero-record-image-box')).toHaveAttribute('data-aspect-ratio', '3/4');
    expect(screen.getByTestId('hero-tag-input')).toBeInTheDocument();
  });
});
