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
  /** Replace the queue only while nothing is being read, so a data refresh never cuts the voice. */
  load(next: BulletinSegment[]): void {
    if (state.status === 'idle') build(next);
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
