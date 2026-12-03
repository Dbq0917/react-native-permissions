import {RESULTS} from './results.ts';
import type {Permission, PermissionStatus, Rationale} from './types';

/**
 * Short time-to-live for permission status reads.
 *
 * The cache only absorbs very recent reads (for example a `check` performed when a
 * screen mounts followed by a `request` from the same screen). It is always invalidated
 * when the app returns to the foreground, so changes made in the system Settings are
 * picked up by the next read instead of being served stale.
 */
export const DEFAULT_PERMISSION_CACHE_TTL_MS = 5_000;

/** Statuses that mean the permission has already been granted and must never prompt again. */
const AUTHORIZED_STATUSES: ReadonlySet<PermissionStatus> = new Set<PermissionStatus>([
  RESULTS.GRANTED,
  RESULTS.LIMITED,
]);

export const isAuthorizedPermissionStatus = (status: PermissionStatus): boolean =>
  AUTHORIZED_STATUSES.has(status);

export type PermissionCheckFunction = (permission: Permission) => Promise<PermissionStatus>;

export type PermissionRequestFunction = (
  permission: Permission,
  rationale?: Rationale,
) => Promise<PermissionStatus>;

/** The raw permission methods backed by the native bridge (platform specific). */
export interface PermissionCoordinatorBackend {
  check: PermissionCheckFunction;
  request: PermissionRequestFunction;
}

/** A listener invoked when the app returns to the foreground. */
export type PermissionForegroundListener = () => void;

/**
 * Subscribes to app foreground events. The returned function unsubscribes.
 * React Native's `AppState.addEventListener('change', ...)` adapter is supplied by
 * the entry point so this module stays framework-agnostic and testable.
 */
export type PermissionForegroundSubscriber = (listener: PermissionForegroundListener) => () => void;

export type PermissionCoordinatorEvent =
  | {type: 'check-cache-hit'; permission: Permission; status: PermissionStatus}
  | {type: 'check-cache-miss'; permission: Permission}
  | {
      type: 'cache-committed';
      permission: Permission;
      status: PermissionStatus;
      generation: number;
      accepted: boolean;
    }
  | {type: 'cache-invalidated'; permission: Permission | null}
  | {type: 'request-authorized-cache-hit'; permission: Permission; status: PermissionStatus}
  | {
      type: 'request-superseded-old';
      permission: Permission;
      closedGeneration: number;
      nextGeneration: number;
    }
  | {
      type: 'request-bound-new';
      permission: Permission;
      generation: number;
      sharedFlight: boolean;
    }
  | {
      type: 'request-settled';
      permission: Permission;
      generation: number;
      status: PermissionStatus;
    };

export interface PermissionCoordinatorOptions {
  backend: PermissionCoordinatorBackend;
  /** Cache TTL in milliseconds. Defaults to {@link DEFAULT_PERMISSION_CACHE_TTL_MS}. */
  cacheTtlMs?: number;
  /** Clock injection (used by tests with fake timers). Defaults to `Date.now`. */
  now?: () => number;
  /** Foreground subscription adapter; every foreground event invalidates the cache. */
  subscribeToForeground?: PermissionForegroundSubscriber;
  /** Optional event sink used for observability and deterministic tests. */
  onEvent?: (event: PermissionCoordinatorEvent) => void;
}

interface CacheEntry {
  status: PermissionStatus;
  expiresAt: number;
  /** Latest request generation that committed this entry; stale commits are rejected. */
  generation: number;
}

interface PermissionCache {
  get(permission: Permission, now: number): CacheEntry | undefined;
  commit(
    permission: Permission,
    status: PermissionStatus,
    generation: number,
    now: number,
  ): boolean;
  invalidate(permission?: Permission): void;
  clear(): void;
}

/**
 * TTL status cache with generation guard.
 *
 * Concurrent requests for the same permission are bound to generations. When an old
 * binding settles late (for example its native promise resolves after the replacement
 * binding already published), its commit carries a smaller generation and is rejected,
 * so a stale result can never overwrite the current entry.
 */
export class PermissionStatusCache implements PermissionCache {
  private readonly entries = new Map<Permission, CacheEntry>();
  private readonly ttlMs: number;

  constructor(ttlMs: number) {
    this.ttlMs = ttlMs;
  }

  get(permission: Permission, now: number): CacheEntry | undefined {
    const entry = this.entries.get(permission);

    if (entry == null) {
      return undefined;
    }

    if (entry.expiresAt <= now) {
      this.entries.delete(permission);
      return undefined;
    }

    return entry;
  }

  commit(
    permission: Permission,
    status: PermissionStatus,
    generation: number,
    now: number,
  ): boolean {
    const existing = this.entries.get(permission);

    if (existing != null && generation < existing.generation) {
      return false;
    }

    this.entries.set(permission, {
      status,
      generation: Math.max(generation, existing?.generation ?? 0),
      expiresAt: now + this.ttlMs,
    });

    return true;
  }

  invalidate(permission?: Permission): void {
    if (permission == null) {
      this.entries.clear();
      return;
    }

    this.entries.delete(permission);
  }

  clear(): void {
    this.entries.clear();
  }
}

interface NativeFlight {
  generation: number;
  promise: Promise<PermissionStatus>;
  settled: boolean;
}

interface RequestBinding {
  generation: number;
  flight: NativeFlight;
  /** Closed when a newer binding for the same permission replaces it. */
  closed: boolean;
}

interface PermissionSlot {
  /** Monotonic generation for every binding created for this permission. */
  generation: number;
  cache: PermissionCache;
  /** The latest caller binding (the current entry). */
  binding?: RequestBinding;
  /** The single native request flight shared by concurrent bindings. */
  flight?: NativeFlight;
  /** Coalesced `check` reads so concurrent checks only hit the bridge once. */
  checkFlight?: Promise<PermissionStatus>;
}

/**
 * Coordinates permission reads and requests across every entry point (permission page,
 * guidance overlay, ...).
 *
 * Guarantees:
 * - Concurrent `request` calls for the same permission are merged onto one native
 *   flight: the old binding is closed before the new one is bound, so only one native
 *   authorization dialog is presented.
 * - Status reads use a short TTL cache; the cache is actively invalidated on foreground.
 * - Already authorized statuses are returned without invoking the native request.
 * - Cache commits are generation guarded, so superseded entries cannot overwrite newer
 *   results (the old-cache-entry overwrite bug).
 */
export class PermissionCoordinator {
  private readonly backend: PermissionCoordinatorBackend;
  private readonly now: () => number;
  private readonly onEvent?: (event: PermissionCoordinatorEvent) => void;
  private readonly slots = new Map<Permission, PermissionSlot>();
  private readonly unsubscribeForeground?: () => void;
  private readonly cacheFactory: () => PermissionCache;
  private disposed = false;

  constructor(options: PermissionCoordinatorOptions) {
    this.backend = options.backend;
    this.now = options.now ?? ((): number => Date.now());
    this.onEvent = options.onEvent;

    const ttlMs = options.cacheTtlMs ?? DEFAULT_PERMISSION_CACHE_TTL_MS;
    this.cacheFactory = (): PermissionCache => new PermissionStatusCache(ttlMs);

    if (options.subscribeToForeground != null) {
      this.unsubscribeForeground = options.subscribeToForeground(() => {
        this.invalidate();
      });
    }
  }

  /**
   * Reads a permission status. Fresh cache entries are returned directly; expired or
   * missing entries fall back to the native `check`. Concurrent misses are coalesced.
   */
  check(permission: Permission): Promise<PermissionStatus> {
    const slot = this.getSlot(permission);
    const cached = slot.cache.get(permission, this.now());

    if (cached != null) {
      this.emit({type: 'check-cache-hit', permission, status: cached.status});
      return Promise.resolve(cached.status);
    }

    if (slot.checkFlight != null) {
      return slot.checkFlight;
    }

    this.emit({type: 'check-cache-miss', permission});

    const checkFlight = this.backend.check(permission).then(
      (status): PermissionStatus => {
        slot.checkFlight = undefined;
        const accepted = slot.cache.commit(permission, status, slot.generation, this.now());
        this.emit({
          type: 'cache-committed',
          permission,
          status,
          generation: slot.generation,
          accepted,
        });
        return status;
      },
      (error: unknown): Promise<PermissionStatus> => {
        slot.checkFlight = undefined;
        return Promise.reject(error);
      },
    );

    slot.checkFlight = checkFlight;
    return checkFlight;
  }

  /**
   * Requests a permission through the coordination layer.
   *
   * The cache-aware read first ensures an already granted permission never reaches the
   * native dialog. Concurrent calls for the same permission follow close-old -> bind-new
   * and share a single native flight.
   */
  async request(permission: Permission, rationale?: Rationale): Promise<PermissionStatus> {
    const current = await this.check(permission);

    if (isAuthorizedPermissionStatus(current)) {
      this.emit({type: 'request-authorized-cache-hit', permission, status: current});
      return current;
    }

    const slot = this.getSlot(permission);
    const activeFlight = slot.flight;
    const sharedFlight = activeFlight != null && !activeFlight.settled;

    if (sharedFlight) {
      const previousBinding = slot.binding;

      if (previousBinding != null && !previousBinding.closed) {
        // 先关掉旧的绑定：撤销它作为当前条目的权威，并记录关闭顺序。
        previousBinding.closed = true;
        this.emit({
          type: 'request-superseded-old',
          permission,
          closedGeneration: previousBinding.generation,
          nextGeneration: slot.generation + 1,
        });
      }

      slot.generation += 1;
      const binding: RequestBinding = {
        generation: slot.generation,
        flight: activeFlight,
        closed: false,
      };
      slot.binding = binding;
      this.emit({
        type: 'request-bound-new',
        permission,
        generation: binding.generation,
        sharedFlight: true,
      });

      return activeFlight.promise;
    }

    slot.generation += 1;
    const generation = slot.generation;
    const flight: NativeFlight = {
      generation,
      promise: this.startNativeRequest(permission, rationale, slot, generation),
      settled: false,
    };
    slot.flight = flight;
    slot.binding = {generation, flight, closed: false};

    this.emit({
      type: 'request-bound-new',
      permission,
      generation,
      sharedFlight: false,
    });

    return flight.promise;
  }

  /** Returns the freshest cached status without touching the bridge (or `undefined`). */
  getCachedStatus(permission: Permission): PermissionStatus | undefined {
    return this.slots.get(permission)?.cache.get(permission, this.now())?.status;
  }

  /**
   * Invalidates cached statuses. Called on foreground return (and available to callers
   * that know settings changed). Without an argument every permission cache is cleared;
   * in-flight requests are left untouched.
   */
  invalidate(permission?: Permission): void {
    if (permission == null) {
      for (const slot of this.slots.values()) {
        slot.cache.clear();
      }
      this.emit({type: 'cache-invalidated', permission: null});
      return;
    }

    this.slots.get(permission)?.cache.invalidate(permission);
    this.emit({type: 'cache-invalidated', permission});
  }

  /** Unsubscribes the foreground listener. Safe to call multiple times. */
  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    this.unsubscribeForeground?.();
  }

  private startNativeRequest(
    permission: Permission,
    rationale: Rationale | undefined,
    slot: PermissionSlot,
    generation: number,
  ): Promise<PermissionStatus> {
    // Dispatch through a microtask so the close/bind events are emitted before the
    // native bridge call is observed by tests and integrations. The flight is attached
    // to the slot synchronously by the caller; authority is re-checked at settlement so
    // a superseded flight can never publish or clear the current slot state.

    return Promise.resolve()
      .then((): Promise<PermissionStatus> => this.backend.request(permission, rationale))
      .then(
        (status): PermissionStatus => {
          if (slot.flight?.generation === generation) {
            slot.flight.settled = true;
            const accepted = slot.cache.commit(permission, status, generation, this.now());
            this.emit({
              type: 'cache-committed',
              permission,
              status,
              generation,
              accepted,
            });
            slot.flight = undefined;
          }

          this.emit({type: 'request-settled', permission, generation, status});
          return status;
        },
        (error: unknown): Promise<PermissionStatus> => {
          if (slot.flight?.generation === generation) {
            slot.flight.settled = true;
            slot.flight = undefined;
          }

          return Promise.reject(error);
        },
      );
  }

  private getSlot(permission: Permission): PermissionSlot {
    let slot = this.slots.get(permission);

    if (slot == null) {
      slot = {generation: 0, cache: this.cacheFactory()};
      this.slots.set(permission, slot);
    }

    return slot;
  }

  private emit(event: PermissionCoordinatorEvent): void {
    this.onEvent?.(event);
  }
}

/** Convenience factory for the coordination layer. */
export const createPermissionCoordinator = (
  options: PermissionCoordinatorOptions,
): PermissionCoordinator => new PermissionCoordinator(options);
