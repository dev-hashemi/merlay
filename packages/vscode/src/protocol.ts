/**
 * postMessage protocol between the extension host and the Merlay webview.
 * Pure types only — no `vscode` import so both sides (and tests) can use this.
 */

export const MERLAY_EDITOR_VIEW_TYPE = 'merlay.mermaidEditor';

export function normalizeSource(code: string): string {
  return code.replace(/\r\n/g, '\n').trim();
}

export type HostToWebviewMessage =
  | { type: 'merlay/init' | 'merlay/update'; code: string; bindingId: number }
  | { type: 'merlay/theme' };

export type WebviewToHostMessage =
  | { type: 'merlay/ready' }
  | { type: 'merlay/codeChange'; code: string; bindingId: number; baseCode: string }
  | { type: 'merlay/notify'; message: string };
