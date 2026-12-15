import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AI_AGENT_CATALOG } from '../../utils/aiAgentCatalog';
import AiAgentHeroCard, { AGENT_HERO_THEMES } from './AiAgentHeroCard';

afterEach(() => {
  cleanup();
});

describe('AiAgentHeroCard', () => {
  it('renders dedicated themed hero cards and capabilities for all 9 AI agents', () => {
    for (const def of AI_AGENT_CATALOG) {
      const { unmount } = render(
        <AiAgentHeroCard
          agentKey={def.key}
          titleFa={def.titleFa}
          subtitleFa={def.subtitleFa}
          descriptionFa={def.descriptionFa}
          badgeColor={def.badgeColor}
          canChat={true}
          onQuickPrompt={vi.fn()}
        />,
      );
      expect(screen.getByTestId(`agent-hero-card-${def.key}`)).toBeTruthy();
      expect(screen.getByText(AGENT_HERO_THEMES[def.key].taglineFa)).toBeTruthy();
      expect(screen.getByText(AGENT_HERO_THEMES[def.key].capabilitiesFa[0])).toBeTruthy();
      unmount();
    }
  });

  it('triggers onQuickPrompt when a quick prompt pill is clicked', () => {
    const onQuickPrompt = vi.fn();
    render(
      <AiAgentHeroCard
        agentKey="lead_orchestrator"
        titleFa="دستیار من"
        subtitleFa="هماهنگ‌کننده"
        descriptionFa="توضیح"
        badgeColor="#6366f1"
        canChat={true}
        onQuickPrompt={onQuickPrompt}
      />,
    );
    const firstPrompt = AGENT_HERO_THEMES.lead_orchestrator.quickPromptsFa[0];
    fireEvent.click(screen.getByRole('button', { name: new RegExp(firstPrompt) }));
    expect(onQuickPrompt).toHaveBeenCalledWith(firstPrompt);
  });
});
