import { WINDOW_HEARTBEAT_GRACE_MS } from "./protocol.js";

export function createPopupHtml(): string {
  return `<!doctype html>
<html>
  <head>
    <meta charset="UTF-8" />
    <title>Grid</title>
    <style>body { margin: 0 }</style>
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  </head>
  <body>
    <div id="multiscreen-grid-root"></div>
    <script type="module">
      // No application bundle, auth or media connection: React portals live in the opener.
      const params = new URLSearchParams(location.search);
      const root = document.getElementById("multiscreen-grid-root");
      if (root) root.id = params.get("rootId") ?? root.id;
      document.title = params.get("title") ?? document.title;
      const ownerId = params.get('owner');
      const windowId = params.get('id');
      const name = params.get('channel');
      if (!ownerId || !windowId || !name || !window.opener) {
        window.close();
      } else {
        const channel = new BroadcastChannel(name);
        let lastHeartbeat = Date.now();
        const geometry = () => ({
          screenId: \`\${screen.availLeft ?? screen.left ?? 0}:\${screen.availTop ?? screen.top ?? 0}\`,
          width: innerWidth,
          height: innerHeight,
          x: screenX,
          y: screenY,
        });
        let previous = '';
        const report = (type) => {
          const current = geometry();
          const serialized = JSON.stringify(current);
          if (type === 'hello' || serialized !== previous) {
            previous = serialized;
            channel.postMessage({ type, ownerId, windowId, geometry: current });
          }
        };
        channel.addEventListener('message', ({ data }) => {
          if (data?.type === 'heartbeat' && data.id === ownerId) lastHeartbeat = Date.now();
          if (data?.type === 'close-all' && data.ownerId === ownerId) window.close();
          if (
            data?.type === 'assign' &&
            data.ownerId === ownerId &&
            data.windowId === windowId &&
            Array.isArray(data.tileIds)
          ) {
            document.documentElement.dataset.tiles = data.tileIds.join(',');
          }
        });
        report('hello');
        window.addEventListener('resize', () => report('geometry'));
        // A delayed tick after a freeze is not evidence that the opener died.
        let lastTick = Date.now();
        const timer = setInterval(() => {
          const now = Date.now();
          const stalled = now - lastTick > 2000;
          lastTick = now;
          if (stalled) {
            lastHeartbeat = now;
            report('geometry');
            return;
          }
          if (now - lastHeartbeat >= ${WINDOW_HEARTBEAT_GRACE_MS} || !window.opener || window.opener.closed) {
            window.close();
            return;
          }
          report('geometry');
        }, 500);
        window.addEventListener(
          'pagehide',
          () => {
            clearInterval(timer);
            channel.postMessage({ type: 'bye', ownerId, windowId });
            channel.close();
          },
          { once: true },
        );
      }
    </script>
  </body>
</html>
`;
}
