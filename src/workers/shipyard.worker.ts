/** Finds the ship's outline and builds the ship off the page, so the screen never freezes while it does. */
import { buildShip, outlineShip, shipBuffers } from '../naval/shipyard';
import type { YardAnswer, YardJob } from '../naval/shipyard/client';

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = ({ data }: MessageEvent<YardJob>) => {
  if (data.task === 'outline') {
    const answer: YardAnswer<'outline'> = outlineShip(data.input);
    self.postMessage(answer, answer.ok ? [answer.mask.buffer as ArrayBuffer] : []);
    return;
  }
  const answer: YardAnswer<'build'> = buildShip(data.input);
  self.postMessage(answer, answer.ok ? shipBuffers(answer.ship) : []);
};
