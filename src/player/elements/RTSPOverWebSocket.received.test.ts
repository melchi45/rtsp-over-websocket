// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { RTSPOverWebSocket } from './RTSPOverWebSocket';

type Internals = {
  rateTotalElement: HTMLElement;
  onRTSPOverWebSocketRecv(recv: object): void;
  onRTSPOverWebSocketStatistics(statistics: object): void;
};

describe('received data', () => {
  it('REQ-PLY-156: tells what the network carried in the last second', () => {
    const element = new RTSPOverWebSocket() as RTSPOverWebSocket & Internals;
    const told: unknown[] = [];
    element.addEventListener('statistics', (event) => told.push((event as CustomEvent).detail.statistics));
    element.onRTSPOverWebSocketRecv({ channelId: 0, current: 8000, total: 24000 });
    element.onRTSPOverWebSocketRecv({ channelId: 0, current: 0, total: 24000 });
    element.onRTSPOverWebSocketRecv({ channelId: 0 });
    expect(told).toEqual([{ type: 'recv', bits: 8000, totalBits: 24000 }, { type: 'recv', bits: 0, totalBits: 24000 }]);
  });

  it('the total of the statistics panel is the running total of the video, not a sum of totals', () => {
    const element = new RTSPOverWebSocket() as RTSPOverWebSocket & Internals;
    element.rateTotalElement = document.createElement('span');
    [1000, 2000, 3000].forEach((bytes) => element.onRTSPOverWebSocketStatistics({ type: 'fps', decodedBytesDecodedPerSec: bytes }));
    expect(element.rateTotalElement.textContent).toBe('Total 2.930 KB');
  });
});
