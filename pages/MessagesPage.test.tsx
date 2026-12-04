import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import MessagesPage from './MessagesPage';

vi.mock('../components/notifications/messaging/MessagingSurfacePrototype', () => ({
  default: ({ initialFilter, initialConversationKey }: { initialFilter: string; initialConversationKey: string }) =>
    <output>{initialFilter}:{initialConversationKey}</output>,
}));

it.each([
  ['/messages', 'internal:live:internal:mine'],
  ['/messages?botDirectThread=thread-a', 'bot_direct:live:bot_direct:thread-a'],
  ['/messages?conversation=user%3Atest', 'internal:live:internal:user:test'],
])('opens the requested messaging view for %s', async (path, expected) => {
  render(<MemoryRouter initialEntries={[path]}><MessagesPage /></MemoryRouter>);
  expect(await screen.findByText(expected)).toBeInTheDocument();
});
