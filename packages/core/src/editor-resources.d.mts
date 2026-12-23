import type { WebViewConfiguration } from './webview-context.ts';
export const EDITOR_TARGET: 'mizar-editor';
export function withEditorWebViewConfiguration(input?: WebViewConfiguration): WebViewConfiguration;
export function snapshotEditorCompiledConfiguration(input: unknown): WebViewConfiguration;
