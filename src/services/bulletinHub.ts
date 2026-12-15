import {
  createBulletinPlayer,
  type BulletinPlayer,
  type BulletinSegment,
  type BulletinState,
} from './marketIntel';

/**
 * One voice bulletin for the whole app. The Market Watch page loads the edition into it, and a small
 * player keeps it running on every other screen. The player object lives here, not in a page, so
 * leaving the page does not cut the voice.
 */
const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
const IDLE: BulletinState = { status: 'idle', index: 0, supported, voiceName: null };

let state: BulletinState = IDLE;
let segments: BulletinSegment[] = [];
let player: BulletinPlayer | null = null;
let rate = 1;
const subs = new Set<() => void>();

function emit(): void {
  subs.forEach((fn) => fn());
}

function sameSegments(a: readonly BulletinSegment[], b: readonly BulletinSegment[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].text !== b[i].text || a[i].lang !== b[i].lang || a[i].itemId !== b[i].itemId) {
      return false;
    }
  }
  return true;
}

function build(next: BulletinSegment[]): void {
  player?.dispose();
  segments = next;
  state = IDLE;
  player =
    next.length > 0
      ? createBulletinPlayer(next, (s) => {
          state = s;
          emit();
        })
      : null;
  emit();
}

export const bulletinHub = {
  subscribe(fn: () => void): () => void {
    subs.add(fn);
    return () => {
      subs.delete(fn);
    };
  },
  getState: (): BulletinState => state,
  getSegments: (): BulletinSegment[] => segments,
  /** Replace the queue only while nothing is being read and content actually changed (prevents render loops). */
  load(next: BulletinSegment[]): void {
    if (state.status !== 'idle') return;
    if (sameSegments(segments, next)) return;
    build(next);
  },
  /** Replace the queue and start reading it. */
  playQueue(next: BulletinSegment[], from = 0): void {
    build(next);
    player?.setRate(rate);
    player?.play(from);
  },
  play: (from = 0) => player?.play(from),
  pause: () => player?.pause(),
  resume: () => player?.resume(),
  stop: () => player?.stop(),
  next: () => player?.next(),
  prev: () => player?.prev(),
  setRate(r: number): void {
    rate = r;
    player?.setRate(r);
  },
};
