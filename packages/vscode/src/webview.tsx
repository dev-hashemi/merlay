import * as React from 'react';
import { createRoot } from 'react-dom/client';
import {
  NativeMermaidView,
  renderMermaidWithNpm,
  type HostAdapter,
} from '@merlay/core';
import { normalizeSource, type HostToWebviewMessage, type WebviewToHostMessage } from './protocol';

interface VsCodeApi {
  postMessage: (message: WebviewToHostMessage) => void;
}

function getVsCodeApi(): VsCodeApi | null {
  try {
    const w = window as unknown as {
      acquireVsCodeApi?: () => VsCodeApi;
    };
    return w.acquireVsCodeApi?.() ?? null;
  } catch {
    return null;
  }
}

const FALLBACK_CODE = 'flowchart LR\n    A["Start"] --> B["Process"]\n    B --> C["End"]';

function MerlayWebviewApp(): React.ReactElement {
  const apiRef = React.useRef<VsCodeApi | null>(null);
  if (apiRef.current === null) {
    apiRef.current = getVsCodeApi();
  }
  // Outside VS Code (plain browser preview) show the fallback immediately.
  const [source, setSource] = React.useState<{ code: string; bindingId: number } | null>(() =>
    apiRef.current ? null : { code: FALLBACK_CODE, bindingId: 0 }
  );
  // Tracks the latest code shown so we can tell a real diagram switch
  // (different diagram) from an echo of our own write-back (same code).
  const sourceRef = React.useRef(source);
  // Bumped on every genuine switch so NativeMermaidView fully remounts with
  // fresh state instead of trying to patch a stale component instance.
  const [viewKey, setViewKey] = React.useState(0);
  const themeSubsRef = React.useRef(new Set<() => void>());

  const host = React.useMemo<HostAdapter>(
    () => ({
      renderMermaid: renderMermaidWithNpm,
      notify: (message: string) => {
        apiRef.current?.postMessage({ type: 'merlay/notify', message });
      },
      subscribeTheme: (cb: () => void) => {
        themeSubsRef.current.add(cb);
        return () => {
          themeSubsRef.current.delete(cb);
        };
      },
    }),
    []
  );

  React.useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    const onMessage = (event: MessageEvent): void => {
      const message = event.data as HostToWebviewMessage;
      if (message.type === 'merlay/init' || message.type === 'merlay/update') {
        const prev = sourceRef.current;
        // Echo guard: identical code (up to surrounding whitespace) is a no-op so
        // our own write-back round-trips keep canvas history and camera.
        if (prev?.bindingId === message.bindingId && normalizeSource(prev.code) === normalizeSource(message.code)) {
          return;
        }
        // A genuine change (e.g. switching to another diagram in the same tab):
        // remount the canvas so no stale state from the previous diagram leaks.
        if (prev !== null) {
          setViewKey((k) => k + 1);
        }
        const next = { code: message.code, bindingId: message.bindingId };
        sourceRef.current = next;
        setSource(next);
      } else if (message.type === 'merlay/theme') {
        themeSubsRef.current.forEach((cb) => cb());
      }
    };
    window.addEventListener('message', onMessage);
    api.postMessage({ type: 'merlay/ready' });
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const bindingId = source?.bindingId;
  const handleCodeChange = React.useCallback((code: string, baseCode: string) => {
    const current = sourceRef.current;
    if (!current || current.bindingId !== bindingId) return;
    sourceRef.current = { code, bindingId };
    // The canvas shows a starter diagram when the underlying document is empty.
    if (source?.code === '' && current.code === '') baseCode = '';
    apiRef.current?.postMessage({ type: 'merlay/codeChange', bindingId, code, baseCode });
  }, [bindingId, source]);

  if (source === null) {
    return <div className="merlay-webview-loading">Loading diagram…</div>;
  }
  return (
    <NativeMermaidView key={viewKey} host={host} initialCode={source.code} onCodeChange={handleCodeChange} />
  );
}

const rootEl = document.getElementById('merlay-root');
if (rootEl) {
  createRoot(rootEl).render(<MerlayWebviewApp />);
}
