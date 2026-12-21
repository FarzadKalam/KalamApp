import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AdaptiveSelectField from './AdaptiveSelectField';
import { ConfigProvider, Modal } from 'antd';
import { resolveOverlayPopupContainer } from '../utils/popupContainer';

describe('AdaptiveSelectField', () => {
  it('keeps the user choice above a high parent modal under the application popup theme', async () => {
    const changed = vi.fn();
    render(<ConfigProvider getPopupContainer={resolveOverlayPopupContainer} theme={{token:{zIndexPopupBase:13000}}}>
      <Modal open zIndex={42000} footer={null} title="اتصال اپراتور">
        <AdaptiveSelectField adaptiveMode="desktop" options={[{label:'همکار نمونه',value:'user'}]} onChange={changed} />
      </Modal>
    </ConfigProvider>);
    fireEvent.mouseDown(screen.getByRole('combobox'));
    const choice=await screen.findByTitle('همکار نمونه');
    await waitFor(()=>expect(Number((choice.closest('.ant-select-dropdown') as HTMLElement).style.zIndex)).toBeGreaterThan(42000));
    fireEvent.click(choice);expect(changed).toHaveBeenCalledWith('user');
  });
  afterEach(() => {
    cleanup();
  });

  it('updates the mobile trigger text immediately after selecting a single option', async () => {
    const handleChange = vi.fn();

    render(
      <AdaptiveSelectField
        adaptiveMode="mobile-sheet"
        value={undefined}
        onChange={handleChange}
        placeholder="انتخاب کنید"
        pickerTitle="وضعیت"
        showSearch={false}
        options={[
          { label: 'ایجاد شده', value: 'created' },
          { label: 'تایید شده', value: 'confirmed' },
        ]}
      />
    );

    const trigger = screen.getByRole('button', { name: 'وضعیت' });
    expect(trigger).toHaveTextContent('انتخاب کنید');

    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole('button', { name: 'تایید شده' }));

    expect(handleChange).toHaveBeenCalledWith('confirmed');
    await waitFor(() => {
      expect(trigger).toHaveTextContent('تایید شده');
    });
  });

  it('mounts the mobile picker surface into a stable overlay root instead of nesting inside the parent modal node', async () => {
    const host = document.createElement('div');
    host.innerHTML = '<div class="ant-modal-root"><div class="ant-modal"></div></div>';
    document.body.appendChild(host);

    const modalRoot = host.querySelector('.ant-modal-root') as HTMLElement;
    const modalNode = host.querySelector('.ant-modal') as HTMLElement;

    render(
      <AdaptiveSelectField
        adaptiveMode="mobile-sheet"
        value={undefined}
        placeholder="انتخاب کنید"
        pickerTitle="وضعیت"
        showSearch={false}
        modalContainer={() => modalNode}
        options={[
          { label: 'ایجاد شده', value: 'created' },
          { label: 'تایید شده', value: 'confirmed' },
        ]}
      />,
      { container: modalNode }
    );

    fireEvent.click(within(modalNode).getByRole('button', { name: 'وضعیت' }));

    const dialog = await screen.findByRole('dialog');
    expect(modalRoot.contains(dialog)).toBe(true);
    expect(modalNode.contains(dialog)).toBe(false);

    host.remove();
  });

  it('uses a more readable mobile trigger layout for long selected labels', () => {
    render(
      <AdaptiveSelectField
        adaptiveMode="mobile-sheet"
        value="product-1"
        pickerTitle="نام محصول"
        options={[
          { label: 'محصول چرمی دست‌دوز مدل کلاسیک بسیار بلند', value: 'product-1' },
        ]}
      />
    );

    const trigger = screen.getByRole('button', { name: 'نام محصول' });
    const text = trigger.querySelector('.kalam-adaptive-picker__trigger-text');

    expect(trigger.classList.contains('kalam-adaptive-picker__trigger--comfortable')).toBe(true);
    expect(text?.classList.contains('is-comfortable')).toBe(true);
  });

  it('keeps desktop select popups out of the local overlay container by default', async () => {
    const host = document.createElement('div');
    host.innerHTML = '<div class="ant-modal"><div class="mount"></div></div>';
    document.body.appendChild(host);

    const modalNode = host.querySelector('.ant-modal') as HTMLElement;
    const mountNode = host.querySelector('.mount') as HTMLElement;

    render(
      <AdaptiveSelectField
        adaptiveMode="desktop"
        value={undefined}
        options={[
          { label: 'ایجاد شده', value: 'created' },
          { label: 'تایید شده', value: 'confirmed' },
        ]}
        getPopupContainer={() => modalNode}
      />,
      { container: mountNode }
    );

    fireEvent.mouseDown(within(mountNode).getByRole('combobox'));

    const dropdown = await screen.findByRole('listbox');
    expect(modalNode.contains(dropdown)).toBe(false);

    host.remove();
  });

  it('can keep desktop select popups inside the local overlay container when requested', async () => {
    const host = document.createElement('div');
    host.innerHTML = '<div class="ant-modal"><div class="mount"></div></div>';
    document.body.appendChild(host);

    const modalNode = host.querySelector('.ant-modal') as HTMLElement;
    const mountNode = host.querySelector('.mount') as HTMLElement;

    render(
      <AdaptiveSelectField
        adaptiveMode="desktop"
        value={undefined}
        options={[
          { label: 'ایجاد شده', value: 'created' },
          { label: 'تایید شده', value: 'confirmed' },
        ]}
        getPopupContainer={() => modalNode}
        preferLocalPopupContainer
      />,
      { container: mountNode }
    );

    fireEvent.mouseDown(within(mountNode).getByRole('combobox'));

    const dropdown = await screen.findByRole('listbox');
    expect(modalNode.contains(dropdown)).toBe(true);

    host.remove();
  });

  it('supports adding freeform tag values in mobile sheet mode', async () => {
    const handleChange = vi.fn();

    render(
      <AdaptiveSelectField
        adaptiveMode="mobile-sheet"
        mode="tags"
        value={[]}
        onChange={handleChange}
        placeholder="شماره‌های دستی"
        pickerTitle="شماره‌های دستی"
        tokenSeparators={[',', ';']}
        options={[]}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'شماره‌های دستی' }));
    fireEvent.change(await screen.findByPlaceholderText('جستجو...'), {
      target: { value: '09120000000,09350000000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'افزودن' }));
    fireEvent.click(screen.getByRole('button', { name: 'ثبت انتخاب‌ها' }));

    expect(handleChange).toHaveBeenCalledWith(['09120000000', '09350000000']);
    expect(screen.getByRole('button', { name: 'شماره‌های دستی' })).toHaveTextContent('09120000000، 09350000000');
  });

  it('never renders [object Object] for React element option labels in mobile sheet mode', async () => {
    render(
      <AdaptiveSelectField
        adaptiveMode="mobile-sheet"
        value="09120000000"
        pickerTitle="شماره مقصد"
        options={[
          { label: <span>۰۹۱۲۰۰۰۰۰۰۰</span>, value: '09120000000', searchText: '09120000000' },
          { label: <span>۰۹۳۵۰۰۰۰۰۰۰</span>, value: '09350000000', searchText: '09350000000' },
        ]}
      />
    );

    const trigger = screen.getByRole('button', { name: 'شماره مقصد' });
    expect(trigger.textContent).not.toContain('[object Object]');
    expect(trigger).toHaveTextContent('۰۹۱۲۰۰۰۰۰۰۰');

    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).not.toContain('[object Object]');
    expect(within(dialog).getByRole('button', { name: /۰۹۳۵۰۰۰۰۰۰۰/ })).toBeInTheDocument();
  });
});
