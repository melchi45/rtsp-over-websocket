/** For how long nobody sees it before it counts. */
const HIDDEN_MS = 5000;

/** REQ-PLY-171: whether an element is on the screen, in a tab that is shown. */
export class VisibilityWatch {
  private isOnScreen = true;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly observer: IntersectionObserver;

  /** `onChange` at once when it is seen, and 5 s after it is not any more. Returns false to be asked again after as long. */
  constructor(element: Element, private readonly onChange: (isVisible: boolean) => boolean) {
    this.observer = new IntersectionObserver((entries) => {
      this.isOnScreen = entries[entries.length - 1].isIntersecting;
      this.look();
    });
    this.observer.observe(element);
    document.addEventListener('visibilitychange', this.look);
  }

  stop(): void {
    this.observer.disconnect();
    document.removeEventListener('visibilitychange', this.look);
    this.clear();
  }

  private readonly look = (): void => {
    if (this.isOnScreen && !document.hidden) {
      this.clear();
      this.onChange(true);
    } else this.timer ??= setTimeout(this.hide, HIDDEN_MS);
  };

  private readonly hide = (): void => {
    this.timer = null;
    if (!this.onChange(false)) this.timer = setTimeout(this.hide, HIDDEN_MS);
  };

  private clear(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}

/** REQ-PLY-172: the profile to change to, or null. 10 % around the limit change nothing. */
export function profileFor(pixels: number, current: string | null, { small, large, width = 640 }: { small: string; large: string; width?: number }): string | null {
  if (pixels <= 0) return null; // not shown
  const isKnown = current === small || current === large;
  const wanted = pixels < (isKnown && current === large ? width * 0.9 : isKnown ? width * 1.1 : width) ? small : large;
  return wanted === current ? null : wanted;
}
