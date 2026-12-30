import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import "@testing-library/jest-dom/vitest";
import { WindowNotice } from '../src/react/WindowNotice.js';
import type { WindowsController } from '../src/react/useWindows.js';

function controller(overrides: Partial<WindowsController> = {}): WindowsController {
  return {
    coordinator: true,
    supported: true,
    screenAPI: false,
    denied: false,
    ready: true,
    blocked: false,
    windows: [],
    manager: null,
    open: vi.fn(),
    distribute: vi.fn(),
    close: vi.fn(),
    ...overrides,
  };
}

it('explica por que as janelas extras não estão disponíveis nesta aba', () => {
  render(<WindowNotice controller={controller({ coordinator: false })} />);
  expect(screen.getByRole('status')).toHaveTextContent('Another tab manages windows.');
});

it('avisa quando a janela é bloqueada e quando a permissão de monitores é negada', () => {
  const { rerender } = render(<WindowNotice controller={controller({ blocked: true })} />);
  expect(screen.getByRole('status')).toHaveTextContent('Popup blocked.');
  rerender(<WindowNotice controller={controller({ denied: true })} />);
  expect(screen.getByRole('status')).toHaveTextContent('Screen access denied.');
});

it('não mostra aviso quando não há problema nem suporte a janelas', () => {
  const { rerender } = render(<WindowNotice controller={controller()} />);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  rerender(<WindowNotice controller={controller({ supported: false })} />);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});
