/**
 * Three-free Single WebGL Context lease registry (`WebGLRenderer === 1`).
 * Kept separate from `SingleWebGLContext.ts` so MapLibre views can enforce
 * single-context handovers without pulling Three.js into their initial chunk.
 */

export class SingleWebGLViolationError extends Error {
  public readonly activeOwner: string;
  public readonly attemptedOwner: string;

  constructor(activeOwner: string, attemptedOwner: string) {
    super(
      `Single WebGL Budget Violation (WebGLRenderer === 1): Cannot open second context "${attemptedOwner}" while "${activeOwner}" is active.`
    );
    this.name = 'SingleWebGLViolationError';
    this.activeOwner = activeOwner;
    this.attemptedOwner = attemptedOwner;
  }
}

export interface WebGLLeaseHandle {
  readonly ownerId: string;
  readonly acquiredAtMs: number;
  release: () => void;
}

export class SingleWebGLContextRegistry {
  private activeOwnerId: string | null = null;
  private activeReleaseFn: (() => void) | null = null;
  private acquiredAtMs = 0;
  private totalHandovers = 0;

  public acquireStrict(ownerId: string, onRelease?: () => void): WebGLLeaseHandle {
    if (this.activeOwnerId !== null) {
      throw new SingleWebGLViolationError(this.activeOwnerId, ownerId);
    }

    const now = Date.now();
    this.activeOwnerId = ownerId;
    this.activeReleaseFn = onRelease ?? null;
    this.acquiredAtMs = now;

    let released = false;
    return {
      ownerId,
      acquiredAtMs: now,
      release: () => {
        if (released) return;
        released = true;
        if (this.activeOwnerId === ownerId) {
          const cb = this.activeReleaseFn;
          this.activeOwnerId = null;
          this.activeReleaseFn = null;
          this.acquiredAtMs = 0;
          if (cb) cb();
        }
      },
    };
  }

  public handover(nextOwnerId: string, onRelease?: () => void): WebGLLeaseHandle {
    if (this.activeOwnerId !== null) {
      const cb = this.activeReleaseFn;
      this.activeOwnerId = null;
      this.activeReleaseFn = null;
      this.acquiredAtMs = 0;
      this.totalHandovers += 1;
      if (cb) cb();
    }
    return this.acquireStrict(nextOwnerId, onRelease);
  }

  public releaseAll(): void {
    if (this.activeOwnerId !== null) {
      const cb = this.activeReleaseFn;
      this.activeOwnerId = null;
      this.activeReleaseFn = null;
      this.acquiredAtMs = 0;
      if (cb) cb();
    }
  }

  public getStatus(): {
    activeRendererCount: 0 | 1;
    maxAllowedRenderers: 1;
    activeOwnerId: string | null;
    acquiredAtMs: number;
    totalHandovers: number;
  } {
    return {
      activeRendererCount: this.activeOwnerId ? 1 : 0,
      maxAllowedRenderers: 1,
      activeOwnerId: this.activeOwnerId,
      acquiredAtMs: this.acquiredAtMs,
      totalHandovers: this.totalHandovers,
    };
  }
}

export const singleWebGLContext = new SingleWebGLContextRegistry();
