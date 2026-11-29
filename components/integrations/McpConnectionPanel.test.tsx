import React from 'react';
import { App } from 'antd';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import McpConnectionPanel from './McpConnectionPanel';

const { endpointBase } = vi.hoisted(() => ({ endpointBase: 'https://api.example.test' }));

vi.mock('../../utils/runtimeConfig', () => ({ publicRuntimeConfig: { supabaseUrl: endpointBase } }));
vi.mock('../../utils/saasPlanFeatures', () => ({ hasMcpAccessFeature: async () => true }));
vi.mock('../../supabaseClient', () => ({
  supabase: {
    from: () => ({
      select() { return this; },
      eq() { return this; },
      is() { return this; },
      order: async () => ({ data: [], error: null }),
    }),
  },
}));

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

afterEach(() => {
  cleanup();
  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
  else Reflect.deleteProperty(navigator, 'clipboard');
});

it('shows browser sign-in for both Codex clients and copies shell-specific commands', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  render(<App><McpConnectionPanel orgId="test-org" /></App>);

  expect(await screen.findByText('اتصال در اپ Codex یا افزونهٔ VS Code')).toBeVisible();
  expect(screen.getByRole('tab', { name: 'Codex' })).toHaveAttribute('aria-selected', 'true');
  for (const header of ['HTTP headers', 'Headers from environment variables']) {
    expect(screen.getByText(header).closest('dt')?.nextElementSibling).toHaveTextContent('خالی بگذارید.');
  }

  const addCommand = `codex mcp add tazesystem --url ${endpointBase}/functions/v1/mcp-server`;
  fireEvent.click(screen.getByRole('button', { name: /اتصال از ترمینال با ورود در مرورگر/ }));
  fireEvent.click(screen.getByRole('button', { name: 'کپی دستور اتصال Codex' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(addCommand));

  fireEvent.click(screen.getByRole('button', { name: /اتصال از ترمینال با توکن شخصی/ }));
  fireEvent.click(screen.getByRole('button', { name: 'کپی دستور ورود توکن در PowerShell' }));
  expect(writeText).toHaveBeenLastCalledWith(expect.stringMatching(/^\$env:TAZE_MCP_TOKEN = .*Read-Host.*-AsSecureString/));

  fireEvent.click(screen.getByRole('tab', { name: 'مک و لینوکس (Bash یا Zsh)' }));
  fireEvent.click(screen.getByRole('button', { name: 'کپی دستور ورود توکن در Bash یا Zsh' }));
  expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining('IFS= read -rs TAZE_MCP_TOKEN'));

  fireEvent.click(screen.getByRole('button', { name: 'کپی دستور ثبت Codex با توکن' }));
  expect(writeText).toHaveBeenLastCalledWith(`${addCommand} --bearer-token-env-var TAZE_MCP_TOKEN`);
});
