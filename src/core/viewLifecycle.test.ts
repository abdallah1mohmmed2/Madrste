import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getRegisteredViewCleanupCount,
  registerViewCleanup,
  runViewCleanup,
} from './viewLifecycle';
import { store } from './store';

test('registerViewCleanup deduplicates identical callbacks and clears after execution', () => {
  runViewCleanup();
  assert.equal(getRegisteredViewCleanupCount(), 0);

  let count = 0;
  const cleanup = () => {
    count++;
  };

  registerViewCleanup(cleanup);
  registerViewCleanup(cleanup);
  assert.equal(getRegisteredViewCleanupCount(), 1);

  runViewCleanup();
  assert.equal(count, 1);
  assert.equal(getRegisteredViewCleanupCount(), 0);

  runViewCleanup();
  assert.equal(count, 1);
});

test('unregister callback returned by registerViewCleanup prevents execution', () => {
  runViewCleanup();
  let called = false;
  const unregister = registerViewCleanup(() => {
    called = true;
  });

  assert.equal(getRegisteredViewCleanupCount(), 1);
  unregister();
  assert.equal(getRegisteredViewCleanupCount(), 0);

  runViewCleanup();
  assert.equal(called, false);
});

test('store.subscribe deduplicates references, unsubscribes cleanly, and skips redundant navigate', () => {
  const initialRoute = store.state.route;
  const baseCount = store.getListenerCount();
  let notifications = 0;
  const listener = () => {
    notifications++;
  };

  const unsub1 = store.subscribe(listener);
  store.subscribe(listener);
  assert.equal(store.getListenerCount(), baseCount + 1);

  // Navigating to the current active route should be a no-op
  store.navigate(initialRoute);
  assert.equal(notifications, 0);

  // Navigating to a different route notifies exactly once
  const nextRoute = initialRoute === 'dashboard' ? 'reports' : 'dashboard';
  store.navigate(nextRoute);
  assert.equal(notifications, 1);

  // Unsubscribing prevents further calls and removes reference
  unsub1();
  assert.equal(store.getListenerCount(), baseCount);

  store.navigate(initialRoute);
  assert.equal(notifications, 1);
});
