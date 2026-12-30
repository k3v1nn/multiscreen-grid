# multiscreen-grid

Distribui quadros entre monitores, mantendo a conexão de mídia na página principal. O pacote não abre conexões de vídeo: o aplicativo fornece os elementos e as fontes. As janelas extras recebem portais React ou conteúdo DOM montado pelo consumidor.

## Instalação local

Com Node 22.12+ e npm, execute `npm ci && npm run build` neste diretório. No aplicativo:

```sh
npm install /caminho/para/multiscreen-grid
# Apenas para o adaptador, se ainda não estiverem instalados:
npm install react react-dom
cp node_modules/multiscreen-grid/public/popup.html public/popup.html
```

Sirva o arquivo em `/popup.html` na mesma origem, sem redirecionar para a aplicação. Também é possível responder com `createPopupHtml()` e `Content-Type: text/html; charset=utf-8`. O arquivo é exportado como `multiscreen-grid/popup.html`. A política de conteúdo precisa permitir o script da página e a janela precisa manter `window.opener`.

## TypeScript sem React

A raiz e `/core` expõem a mesma API ESM. `distribute` retorna um `Map` por tela; `computeLayout` calcula retângulos em pixels. Quadros com `featured` ou `pinned` ficam na tela principal.

```ts
import { channelName, WindowManager, distribute, computeLayout } from 'multiscreen-grid/core';

const button = document.querySelector('button')!;
button.disabled = true;
const options = { channelPrefix: 'demo:', title: 'Monitor' };
const manager = new WindowManager('room', 'user', ({ coordinator, windows }) => {
  button.disabled = !coordinator;
  const screens = [
    { id: 'main', primary: true, width: innerWidth, height: innerHeight },
    ...windows.map(w => ({ id: w.id, ...w.geometry })),
  ];
  const parts = distribute([{ id: 'a', pinned: true }, { id: 'b' }], screens);
  for (const w of windows) {
    const cells = computeLayout(parts.get(w.id)!.layout);
    w.root.replaceChildren(...cells.map(c => {
      const el = w.root.ownerDocument.createElement('div');
      el.textContent = c.id;
      el.style.cssText = `position:absolute;left:${c.x}px;top:${c.y}px;width:${c.width}px;height:${c.height}px`;
      return el;
    }));
  }
}, { window, id: crypto.randomUUID(), channel: new BroadcastChannel(channelName('room', 'user', options.channelPrefix)) }, options);
const stop = manager.start();
button.onclick = () => manager.open();
// Chame stop() ao desmontar a página.
```

## React 18+

```tsx
import { useMemo } from 'react';
import { useWindows, useDistribution, WindowGrid, WindowNotice } from 'multiscreen-grid/react';

function Screens({ width, height }: { width: number; height: number }) {
  const ctrl = useWindows('room', 'user', { title: 'Monitor' });
  const input = useMemo(() => ({
    tiles: ['a', 'b', 'c', 'd'].map(id => ({ id })),
    screens: [{ id: 'main', width, height, primary: true },
      ...ctrl.windows.map(w => ({ id: w.id, ...w.geometry }))],
  }), [width, height, ctrl.windows]);
  const parts = useDistribution(input);
  const tile = (id: string) => <span key={id}>{id}</span>;
  return <>
    <button disabled={!ctrl.coordinator} onClick={ctrl.open}>Abrir janela</button>
    {ctrl.screenAPI && <button disabled={!ctrl.coordinator} onClick={ctrl.distribute}>Distribuir</button>}
    <WindowNotice controller={ctrl} />
    {parts.get('main')?.ids.map(tile)}
    {ctrl.windows.map(w => <WindowGrid key={w.id} target={w}
      {...parts.get(w.id)!.layout} renderTile={tile}
      renderHeader={(target, count) => <header>{target.screenNumber}: {count}</header>} />)}
  </>;
}
```

Mantenha a entrada de `useDistribution` estável com `useMemo`. Passe as dimensões atuais da área principal e substitua `tile` pelo seu renderizador. `renderHeader={() => null}` oculta o cabeçalho. `WindowNotice` aceita `messages` com `elsewhere`, `blocked` e `denied`. `ctrl.close()` fecha as extras.

## Configuração e limites

`useWindows` (terceiro argumento) e `WindowManager` (quinto) aceitam `popupUrl` (`/popup.html`), `rootId` (`multiscreen-grid-root`), `windowNamePrefix` (`multiscreen-grid-`), `channelPrefix` (`multiscreen-grid:`) e `title` (`Grid` na casca). A URL transmite os parâmetros à casca; não use segredos nos identificadores. No uso direto, crie o canal com o mesmo prefixo. A aba mais antiga da sessão/usuário coordena as janelas. A casca tolera 15 s sem batimento e reinicia a contagem após congelamento.

- Requer `BroadcastChannel`, contexto seguro e permissão para pop-ups. Abra por gesto do usuário.
- `getScreenDetails()` exige Chromium compatível, HTTPS ou localhost, gesto e permissão. No Firefox/Safari, abra e mova as janelas manualmente. Tela cheia pode ser negada.
- As extras compartilham a thread da aba principal; decodificação e renderização pesadas podem afetar todas.

Verificação: `npm run typecheck`, `npm test`, `npm run build`. Licença MIT.
