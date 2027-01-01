import { CANVAS_FRAME_DRAWN_EVENT } from '../util/canvasFrameEvent';

export interface PictureFrame {
  /** Closed when the callback (or its promise) ends. */
  bitmap: ImageBitmap;
  width: number;
  height: number;
  /** When it was taken, as `performance.now()`. */
  time: number;
}

export type PictureCallback = (frame: PictureFrame) => void | Promise<void>;

export interface PictureOptions {
  /** Pictures per second, at most. Default 5. */
  fps?: number;
  /** In pixels, with the height to match; never larger than the video. Default: as the video. */
  width?: number;
}

/** REQ-PLY-167: the shown picture, a few times per second. One at a time: a slow callback gets fewer. */
export class PictureFeed {
  private readonly interval: number;
  private timer: ReturnType<typeof setInterval>;
  private isBusy = false;
  private last = -Infinity;
  private lastVideoTime = -1;

  constructor(private readonly host: HTMLElement, private readonly callback: PictureCallback, private readonly options: PictureOptions = {}) {
    const fps = options.fps ?? 5;
    if (!(fps > 0)) throw new RangeError('fps must be more than 0');
    this.interval = 1000 / fps;
    this.timer = setInterval(() => this.lookAtVideo(), this.interval);
    // A WebGL canvas can be read only right after it was drawn. The event does not bubble, but it can be caught on its way down.
    HTMLElement.prototype.addEventListener.call(host, CANVAS_FRAME_DRAWN_EVENT, this.onCanvas, true);
  }

  stop(): void {
    clearInterval(this.timer);
    HTMLElement.prototype.removeEventListener.call(this.host, CANVAS_FRAME_DRAWN_EVENT, this.onCanvas, true);
  }

  private lookAtVideo(): void {
    const video = this.host.querySelector('video');
    if (video === null || video.readyState < 2 || video.videoWidth === 0 || video.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = video.currentTime;
    void this.give(video, video.videoWidth, video.videoHeight);
  }

  private onCanvas = (event: Event): void => {
    const canvas = event.target;
    // A little early is right: waiting for the next picture would halve the rate at times.
    if (!(canvas instanceof HTMLCanvasElement) || performance.now() - this.last < this.interval * 0.8) return;
    void this.give(canvas, canvas.width, canvas.height);
  };

  private async give(source: HTMLVideoElement | HTMLCanvasElement, width: number, height: number): Promise<void> {
    if (this.isBusy) return;
    this.isBusy = true;
    const time = this.last = performance.now();
    try {
      const wanted = this.options.width;
      const size = wanted !== undefined && wanted < width ? { resizeWidth: wanted, resizeHeight: Math.max(1, Math.round((height * wanted) / width)) } : undefined;
      const bitmap = await createImageBitmap(source, size);
      try {
        await this.callback({ bitmap, width: bitmap.width, height: bitmap.height, time });
      } finally {
        bitmap.close();
      }
    } catch (error) {
      console.error('picture callback failed:', error); // must not stop the video
    } finally {
      this.isBusy = false;
    }
  }
}
