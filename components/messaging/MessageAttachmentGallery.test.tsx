import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MessageAttachmentGallery from './MessageAttachmentGallery';

afterEach(() => {
  cleanup();
});

describe('MessageAttachmentGallery', () => {
  it('makes attachments after the fourth image reachable and never falls back to the heavy original', () => {
    const attachments = Array.from({ length: 7 }, (_, i) => ({ name: `photo-${i}.jpg`, url: `https://api.test/storage/v1/object/public/images/${i}.jpg` }));
    render(<MessageAttachmentGallery attachments={attachments} />);
    fireEvent.click(screen.getByRole('button', { name: 'نمایش تصویر photo-3.jpg' }));
    expect(screen.getByRole('button', { name: 'نمایش تصویر photo-6.jpg' })).toBeVisible();
    fireEvent.error(screen.getByRole('img', { name: 'photo-0.jpg' }));
    expect(screen.queryByRole('img', { name: 'photo-0.jpg' })).not.toBeInTheDocument();
    expect(document.querySelector(`img[src="${attachments[0].url}"]`)).toBeNull();
  });
  it('تصویر بندانگشتی را کم‌حجم و lazy بارگذاری می‌کند', () => {
    render(<MessageAttachmentGallery attachments={[{
      name: 'نمونه.jpg',
      url: 'https://api.example.test/storage/v1/object/public/images/messages/sample.jpg',
      mimeType: 'image/jpeg',
    }]} />);

    const image = screen.getByRole('img', { name: 'نمونه.jpg' });
    expect(image).toHaveAttribute('loading', 'lazy');
    expect(image).toHaveAttribute('decoding', 'async');
    expect(image.getAttribute('src')).toContain('/storage/v1/render/image/public/');
    expect(image.getAttribute('src')).toContain('width=260');
  });

  it('invokes onRemove without opening the preview modal', () => {
    const onRemove = vi.fn();
    const attachment = {
      name: 'doc.pdf',
      url: 'https://api.example.test/storage/v1/object/public/images/doc.pdf',
      mimeType: 'application/pdf',
    };
    render(<MessageAttachmentGallery attachments={[attachment]} onRemove={onRemove} />);

    fireEvent.click(screen.getByRole('button', { name: 'حذف doc.pdf' }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith(expect.objectContaining({ name: 'doc.pdf', url: attachment.url }));
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('opens a sandboxed PDF iframe preview modal when clicking a PDF attachment', () => {
    const attachment = {
      name: 'contract.pdf',
      url: 'https://api.example.test/storage/v1/object/public/images/contract.pdf',
      mimeType: 'application/pdf',
    };
    render(<MessageAttachmentGallery attachments={[attachment]} />);

    fireEvent.click(screen.getByRole('button', { name: 'پیش‌نمایش فایل contract.pdf' }));
    const iframe = document.querySelector('iframe[title="contract.pdf"]');
    expect(iframe).not.toBeNull();
    expect(iframe).toHaveAttribute('src', attachment.url);
    expect(iframe).toHaveAttribute('sandbox', '');
  });
});
