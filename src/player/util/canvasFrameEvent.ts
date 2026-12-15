/**
 * Event dispatched (non-bubbling, no payload) on the canvas renderer's `<canvas>` right after each
 * frame is drawn (`CanvasRenderer`). Lets a reader such as `FisheyeDewarpView` copy the pixels in the
 * same task: the renderer's WebGL context has no `preserveDrawingBuffer`, so after compositing the
 * buffer may read back blank. Kept in its own leaf module so `util/` doesn't import the renderer.
 */
export const CANVAS_FRAME_DRAWN_EVENT = 'rtspframedrawn';
