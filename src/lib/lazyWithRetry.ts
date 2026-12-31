import { lazy, type ComponentType } from 'react';

/**
 * Retries a dynamic component import once after a brief delay if a transient network
 * or WebView cache hiccup interrupts chunk loading.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    try {
      return await factory();
    } catch (firstErr) {
      await new Promise((resolve) => setTimeout(resolve, 450));
      try {
        return await factory();
      } catch {
        throw firstErr;
      }
    }
  });
}
