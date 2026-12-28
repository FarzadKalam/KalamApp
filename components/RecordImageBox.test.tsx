import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import RecordImageBox from './RecordImageBox';

vi.mock('../supabaseClient', () => ({
  supabase: { from: () => ({
    select() { return this; }, eq() { return this; }, order() { return this; },
    limit: async () => ({ data: ['sample.png', 'clip.mp4', 'sound.mp3', 'doc.pdf', 'sample.png']
      .map(file_name => ({ file_name, file_url: '/' + file_name })) }),
  }) },
}));
vi.mock('./RecordFilesManager', () => ({ default: ({ open }: any) => open ? <div>مدیر فایل باز شد</div> : null }));
vi.mock('./common/ResilientImage', () => ({ default: ({ src, alt }: any) => <img src={src} alt={alt} /> }));

it('shares one slide index between the box and fullscreen across media types', async () => {
  render(<RecordImageBox moduleId="tasks" recordId="r" imageUrl="/sample.png" canViewFilesManager />);
  fireEvent.click(await screen.findByLabelText('فایل بعدی'));
  fireEvent.click(screen.getByLabelText('تمام‌صفحه'));
  const dialog = await screen.findByRole('dialog');
  expect(dialog.querySelector('video')).toHaveAttribute('src', '/clip.mp4');
  const next = () => fireEvent.click(within(dialog).getByLabelText('فایل بعدی'));
  next();
  expect(dialog.querySelector('audio')).toHaveAttribute('src', '/sound.mp3');
  next();
  expect(dialog.querySelector('iframe')).toHaveAttribute('src', '/doc.pdf');
  next();
  expect(within(dialog).getByAltText('sample.png')).toBeInTheDocument();
  fireEvent.click(within(dialog).getByLabelText('مدیریت فایل‌ها'));
  expect(await screen.findByText('مدیر فایل باز شد')).toBeInTheDocument();
});
