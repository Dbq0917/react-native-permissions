import assert from 'node:assert/strict';
import {describe, test} from 'node:test';
import {createPermissionChecker} from '../checker.ts';
import {RESULTS} from '../results.ts';
import type {Permission, PermissionStatus} from '../types.ts';

const CAMERA = 'ios.permission.CAMERA' as Permission;
const MICROPHONE = 'ios.permission.MICROPHONE' as Permission;

type AppStateStatus = 'active' | 'background' | 'inactive';

const deferred = (): {
  promise: Promise<PermissionStatus>;
  resolve: (status: PermissionStatus) => void;
} => {
  let resolve!: (status: PermissionStatus) => void;
  const promise = new Promise<PermissionStatus>((innerResolve) => {
    resolve = innerResolve;
  });

  return {promise, resolve};
};

describe('createPermissionChecker', () => {
  test('a late response from an older check never overwrites a newer conclusion', async () => {
    const first = deferred();
    const second = deferred();
    let callIndex = 0;

    const checker = createPermissionChecker({
      check: (): Promise<PermissionStatus> => (callIndex++ === 0 ? first.promise : second.promise),
      onAppStateChange: (): (() => void) => () => {},
    });

    const firstCheck = checker.check([CAMERA]);
    const secondCheck = checker.check([MICROPHONE]);

    second.resolve(RESULTS.BLOCKED);
    await secondCheck;

    assert.equal(checker.getSnapshot()[MICROPHONE]?.status, RESULTS.BLOCKED);

    // The first request was sent earlier but resolves later; its conclusion must be ignored.
    first.resolve(RESULTS.GRANTED);
    await firstCheck;

    assert.equal(checker.getSnapshot()[CAMERA], undefined);
    assert.equal(checker.getSnapshot()[MICROPHONE]?.status, RESULTS.BLOCKED);

    checker.remove();
  });

  test('re-reads every watched permission when the app becomes active again', async () => {
    let listener: ((status: AppStateStatus) => void) | undefined;
    const calls: Permission[] = [];

    const checker = createPermissionChecker({
      check: async (permission) => {
        calls.push(permission);
        return RESULTS.GRANTED;
      },
      onAppStateChange: (innerListener: (status: AppStateStatus) => void): (() => void) => {
        listener = innerListener;
        return () => {};
      },
    });

    await checker.check([CAMERA, MICROPHONE]);

    assert.deepEqual(calls, [CAMERA, MICROPHONE]);

    assert.ok(listener);
    listener?.('background');
    listener?.('active');

    // One microtask turn for the void refresh() call, then settle the parallel checks.
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));

    assert.deepEqual(calls, [CAMERA, MICROPHONE, CAMERA, MICROPHONE]);
    assert.equal(checker.getSnapshot()[CAMERA]?.status, RESULTS.GRANTED);

    checker.remove();
  });

  test('refresh bumps the generation so in-flight checks become stale', async () => {
    const inFlight = deferred();
    let callIndex = 0;

    const checker = createPermissionChecker({
      check: (): Promise<PermissionStatus> =>
        callIndex++ === 0 ? inFlight.promise : Promise.resolve(RESULTS.LIMITED),
      onAppStateChange: (): (() => void) => () => {},
    });

    const stale = checker.check([CAMERA]);
    const fresh = checker.refresh([CAMERA]);

    assert.equal((await fresh)[CAMERA].status, RESULTS.LIMITED);

    inFlight.resolve(RESULTS.GRANTED);
    await stale;

    assert.equal(checker.getSnapshot()[CAMERA]?.status, RESULTS.LIMITED);

    checker.remove();
  });

  test('subscribes to AppState changes through the injected subscription by default', async () => {
    const events: AppStateStatus[] = [];
    let removed = false;

    const checker = createPermissionChecker({
      check: async (): Promise<PermissionStatus> => RESULTS.GRANTED,
      onAppStateChange: (listener): (() => void) => {
        listener('active');
        events.push('active');

        return (): void => {
          removed = true;
        };
      },
    });

    assert.deepEqual(events, ['active']);

    checker.remove();
    assert.equal(removed, true);
  });
});
