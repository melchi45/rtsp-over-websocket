/** Puts HTML that lies over the video into a captured picture (REQ-PLY-164). */

interface Size { width: number; height: number }

/** Where the picture lies in its box with `object-fit: contain`. `scale`: box pixels per picture pixel. */
export function containedPicture(box: Size, picture: Size): { x: number; y: number; scale: number } {
  const scale = Math.min(box.width / picture.width, box.height / picture.height);
  return { x: (box.width - picture.width * scale) / 2, y: (box.height - picture.height * scale) / 2, scale };
}

/** A copy that looks the same without the page's style sheets. */
function cloneWithStyles(element: HTMLElement): HTMLElement {
  const copy = element.cloneNode(false) as HTMLElement;
  const style = getComputedStyle(element);
  copy.removeAttribute('id');
  copy.setAttribute('style', Array.from(style, (name) => `${name}:${style.getPropertyValue(name)}`).join(';'));
  element.childNodes.forEach((child) => copy.append(child instanceof HTMLElement ? cloneWithStyles(child) : child.cloneNode(true)));
  return copy;
}

/** `layers` fill a box of the size `box`, in which the picture lies with `object-fit: contain`. */
export async function drawOverPicture(picture: Blob, layers: HTMLElement[], box: Size): Promise<Blob> {
  // First, before the layers move on with the next picture.
  const copies = layers.map(cloneWithStyles);
  const bitmap = await createImageBitmap(picture);
  const { x, y, scale } = containedPicture(box, bitmap);

  const root = document.createElement('div');
  root.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  root.setAttribute('style', `position:relative;width:${box.width}px;height:${box.height}px`);
  root.append(...copies);
  const image = new Image();
  // A data address and not a blob address: the latter would make the canvas unreadable.
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${box.width / scale}" height="${box.height / scale}" viewBox="0 0 ${box.width} ${box.height}">` +
      `<foreignObject width="100%" height="100%">${new XMLSerializer().serializeToString(root)}</foreignObject></svg>`
  )}`;
  await image.decode();

  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d')!;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  context.drawImage(image, -x / scale, -y / scale);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob === null ? reject(new Error('no picture')) : resolve(blob)), 'image/png'));
}
