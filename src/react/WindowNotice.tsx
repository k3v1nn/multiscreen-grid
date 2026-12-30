import type { WindowsController } from './useWindows.js';

const defaults = {
  elsewhere: 'Another tab manages windows.',
  blocked: 'Popup blocked.',
  denied: 'Screen access denied.',
};

export function WindowNotice({ controller, messages }: {
  controller: WindowsController;
  messages?: Partial<typeof defaults>;
}) {
  if (!controller.supported) return null;
  const reason = controller.ready && !controller.coordinator ? 'elsewhere'
    : controller.blocked ? 'blocked' : controller.denied ? 'denied' : null;
  return reason && <p role="status">{messages?.[reason] ?? defaults[reason]}</p>;
}
