import assert from 'node:assert/strict';
import {describe, test} from 'node:test';
import {
  DEFAULT_PERMISSION_CACHE_TTL_MS,
  PermissionStatusCache,
  createPermissionCoordinator,
  type PermissionCoordinatorEvent,
} from '../permissionCoordinator.ts';
import {RESULTS} from '../results.ts';
import type {Permission, PermissionStatus} from '../types.ts';

const CAMERA = 'ios.permission.CAMERA' as Permission;
const MICROPHONE = 'ios.permission.MICROPHONE' as Permission;

const tick = (ms = 0): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

const createDeferred = <T>(): Deferred<T> => {
  let resolve: (value: T) => void = () => {};
  let reject: (reason?: unknown) => void = () => {};
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });

  return {promise, resolve, reject};
};

interface MockBackend {
  checkCalls: Permission[];
  requestCalls: Permission[];
  check: (permission: Permission) => Promise<PermissionStatus>;
  request: (permission: Permission, rationale?: unknown) => Promise<PermissionStatus>;
}

const createMockBackend = (
  checkStatus: PermissionStatus = RESULTS.DENIED,
  requestHandler?: (permission: Permission) => Promise<PermissionStatus>,
): MockBackend => {
  const backend: MockBackend = {
    checkCalls: [],
    requestCalls: [],
    check: async (permission) => {
      backend.checkCalls.push(permission);
      return checkStatus;
    },
    request: async (permission) => {
      backend.requestCalls.push(permission);
      return requestHandler != null ? requestHandler(permission) : RESULTS.GRANTED;
    },
  };

  return backend;
};

const createTestCoordinator = (
  backend: MockBackend,
  cacheTtlMs?: number,
): {
  coordinator: ReturnType<typeof createPermissionCoordinator>;
  events: PermissionCoordinatorEvent[];
  now: {current: number};
  foregroundListeners: Array<() => void>;
} => {
  const events: PermissionCoordinatorEvent[] = [];
  const clock = {current: 1_000};
  const foregroundListeners: Array<() => void> = [];

  const coordinator = createPermissionCoordinator({
    backend,
    now: () => clock.current,
    cacheTtlMs,
    onEvent: (event) => events.push(event),
    subscribeToForeground: (listener) => {
      foregroundListeners.push(listener);
      return (): void => {
        const index = foregroundListeners.indexOf(listener);
        if (index >= 0) {
          foregroundListeners.splice(index, 1);
        }
      };
    },
  });

  return {coordinator, events, now: clock, foregroundListeners};
};

describe('permission coordinator', () => {
  describe('concurrent requests for the same permission', () => {
    test('closes the old binding before binding the new one, uses one native dialog, and blocks stale cache overwrites', async () => {
      const nativeDialog = createDeferred<PermissionStatus>();
      const backend = createMockBackend(RESULTS.DENIED, () => nativeDialog.promise);
      const {coordinator, events} = createTestCoordinator(backend);

      // Entry A: the permission page starts the camera request.
      const firstRequest = coordinator.request(CAMERA);
      await tick();

      assert.equal(
        backend.requestCalls.length,
        1,
        'the first request reaches the native bridge once',
      );
      const firstBind = events.find((event) => event.type === 'request-bound-new');
      assert.ok(firstBind !== undefined);
      assert.equal(firstBind.type, 'request-bound-new');
      if (firstBind.type !== 'request-bound-new') {
        throw new Error('expected a bind event');
      }
      assert.equal(firstBind.generation, 1);
      assert.equal(firstBind.sharedFlight, false);

      // Entry B: the guidance overlay requests the same camera permission concurrently.
      const secondRequest = coordinator.request(CAMERA);
      await tick();

      // Merging means the native request (and therefore the system dialog) happens once.
      assert.equal(
        backend.requestCalls.length,
        1,
        'the concurrent request is merged: only one native authorization dialog',
      );

      // The old entry is closed first ...
      const closeIndex = events.findIndex((event) => event.type === 'request-superseded-old');
      assert.ok(closeIndex >= 0, 'the previous binding is closed when the new request arrives');
      const closeEvent = events[closeIndex];
      assert.ok(closeEvent !== undefined);
      assert.equal(closeEvent.type, 'request-superseded-old');
      if (closeEvent.type !== 'request-superseded-old') {
        throw new Error('expected a supersede event');
      }
      assert.equal(closeEvent.closedGeneration, 1);
      assert.equal(closeEvent.nextGeneration, 2);

      // ... and the new entry is bound after that close, sharing the single flight.
      const sharedBindIndices = events
        .map((event, index) => ({event, index}))
        .filter(({event}) => event.type === 'request-bound-new' && event.sharedFlight === true)
        .map(({index}) => index);
      const secondBindIndex = sharedBindIndices[0];
      assert.ok(secondBindIndex !== undefined);
      assert.ok(secondBindIndex > closeIndex, 'close-old must be emitted before bind-new');
      const secondBind = events[secondBindIndex];
      assert.ok(secondBind !== undefined);
      assert.equal(secondBind.type, 'request-bound-new');
      if (secondBind.type !== 'request-bound-new') {
        throw new Error('expected a shared bind event');
      }
      assert.equal(secondBind.generation, 2);
      assert.equal(secondBind.sharedFlight, true);

      // The single dialog is granted by the user; both entries observe the result.
      nativeDialog.resolve(RESULTS.GRANTED);
      const [firstStatus, secondStatus] = await Promise.all([firstRequest, secondRequest]);

      assert.equal(firstStatus, RESULTS.GRANTED);
      assert.equal(secondStatus, RESULTS.GRANTED);
      assert.equal(coordinator.getCachedStatus(CAMERA), RESULTS.GRANTED);

      // Old-entry overwrite guard: a late commit from a superseded (smaller generation)
      // entry must not replace the current entry's cached result.
      const cache = new PermissionStatusCache(DEFAULT_PERMISSION_CACHE_TTL_MS);
      assert.equal(cache.commit(CAMERA, RESULTS.DENIED, 2, 2_000), true);
      assert.equal(cache.commit(CAMERA, RESULTS.GRANTED, 1, 2_001), false);
      assert.equal(cache.get(CAMERA, 2_001)?.status, RESULTS.DENIED);

      // A genuinely newer entry is still allowed to publish.
      assert.equal(cache.commit(CAMERA, RESULTS.GRANTED, 3, 2_002), true);
      assert.equal(cache.get(CAMERA, 2_002)?.status, RESULTS.GRANTED);

      coordinator.dispose();
    });

    test('coalesces concurrent status checks into one native read', async () => {
      const backend = createMockBackend(RESULTS.DENIED);
      const {coordinator} = createTestCoordinator(backend);

      const [first, second] = await Promise.all([
        coordinator.check(CAMERA),
        coordinator.check(CAMERA),
      ]);

      assert.equal(first, RESULTS.DENIED);
      assert.equal(second, RESULTS.DENIED);
      assert.equal(backend.checkCalls.length, 1);

      coordinator.dispose();
    });

    test('a failed native request releases the slot so a later request retries', async () => {
      const failure = createDeferred<PermissionStatus>();
      let attempts = 0;
      const backend = createMockBackend(RESULTS.DENIED, () => {
        attempts += 1;
        return attempts === 1 ? failure.promise : Promise.resolve(RESULTS.GRANTED);
      });
      const {coordinator} = createTestCoordinator(backend);

      const firstRequest = coordinator.request(CAMERA);
      await tick();
      failure.reject(new Error('native bridge busy'));
      await assert.rejects(firstRequest, /native bridge busy/);

      const status = await coordinator.request(CAMERA);
      assert.equal(status, RESULTS.GRANTED);
      assert.equal(backend.requestCalls.length, 2);

      coordinator.dispose();
    });
  });

  describe('status cache with a short TTL', () => {
    test('serves fresh reads from cache and re-reads the bridge after expiry', async () => {
      const backend = createMockBackend(RESULTS.DENIED);
      const {coordinator, now} = createTestCoordinator(backend, 5_000);

      assert.equal(await coordinator.check(CAMERA), RESULTS.DENIED);
      assert.equal(await coordinator.check(CAMERA), RESULTS.DENIED);
      assert.equal(backend.checkCalls.length, 1);

      now.current += 4_999;
      assert.equal(await coordinator.check(CAMERA), RESULTS.DENIED);
      assert.equal(backend.checkCalls.length, 1, 'still inside the short TTL');

      now.current += 2;
      assert.equal(await coordinator.check(CAMERA), RESULTS.DENIED);
      assert.equal(backend.checkCalls.length, 2, 'TTL expired: next read hits the bridge');

      coordinator.dispose();
    });

    test('already granted cached status never triggers the native request', async () => {
      const backend = createMockBackend(RESULTS.GRANTED);
      const {coordinator} = createTestCoordinator(backend);

      assert.equal(await coordinator.check(CAMERA), RESULTS.GRANTED);
      const status = await coordinator.request(CAMERA);

      assert.equal(status, RESULTS.GRANTED);
      assert.equal(backend.requestCalls.length, 0, 'granted permission must not prompt again');

      coordinator.dispose();
    });

    test('invalidates one permission or every permission on demand', async () => {
      const backend = createMockBackend(RESULTS.DENIED);
      const {coordinator} = createTestCoordinator(backend);

      await coordinator.check(CAMERA);
      await coordinator.check(MICROPHONE);
      assert.equal(backend.checkCalls.length, 2);

      coordinator.invalidate(CAMERA);
      await coordinator.check(CAMERA);
      await coordinator.check(MICROPHONE);
      assert.equal(backend.checkCalls.length, 3, 'only the invalidated camera re-reads');

      coordinator.invalidate();
      await coordinator.check(CAMERA);
      await coordinator.check(MICROPHONE);
      assert.equal(backend.checkCalls.length, 5, 'full invalidation re-reads every permission');

      coordinator.dispose();
    });
  });

  describe('foreground invalidation and settings changes', () => {
    test('returning to foreground invalidates the cache so settings changes apply on the next read', async () => {
      let cameraStatus: PermissionStatus = RESULTS.DENIED;
      const backend: MockBackend = {
        checkCalls: [],
        requestCalls: [],
        check: async (permission) => {
          backend.checkCalls.push(permission);
          return permission === CAMERA ? cameraStatus : RESULTS.DENIED;
        },
        request: async (permission) => {
          backend.requestCalls.push(permission);
          return cameraStatus;
        },
      };
      const {coordinator, foregroundListeners} = createTestCoordinator(backend);

      // The page read the old value before the user left for Settings.
      assert.equal(await coordinator.check(CAMERA), RESULTS.DENIED);
      assert.equal(backend.checkCalls.length, 1);

      // The user grants camera in system Settings and returns to the app.
      cameraStatus = RESULTS.GRANTED;
      for (const listener of [...foregroundListeners]) {
        listener();
      }

      // The next read must observe the Settings change instead of the stale cache.
      assert.equal(await coordinator.check(CAMERA), RESULTS.GRANTED);
      assert.equal(backend.checkCalls.length, 2);

      // A request after the Settings grant resolves from the fresh status without a dialog.
      const status = await coordinator.request(CAMERA);
      assert.equal(status, RESULTS.GRANTED);
      assert.equal(backend.requestCalls.length, 0);

      coordinator.dispose();
    });

    test('dispose unsubscribes the foreground listener', async () => {
      const backend = createMockBackend(RESULTS.DENIED);
      const {coordinator, foregroundListeners} = createTestCoordinator(backend);

      assert.equal(foregroundListeners.length, 1);
      coordinator.dispose();
      assert.equal(foregroundListeners.length, 0);
    });
  });
});
