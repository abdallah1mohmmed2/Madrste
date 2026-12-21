const activeViewCleanups = new Set<() => void>();

/**
 * Registers a disposable cleanup callback (e.g. window/document listeners,
 * intervals, or pending timeouts) for the currently mounted view.
 * All registered callbacks run and clear automatically before route changes.
 */
export function registerViewCleanup(fn: () => void): () => void {
  activeViewCleanups.add(fn);
  return () => {
    activeViewCleanups.delete(fn);
  };
}

export function runViewCleanup(): void {
  if (activeViewCleanups.size === 0) return;
  const fns = Array.from(activeViewCleanups);
  activeViewCleanups.clear();
  for (const fn of fns) {
    fn();
  }
}

export function getRegisteredViewCleanupCount(): number {
  return activeViewCleanups.size;
}
