/**
 * Reads a boolean HTML attribute value the way `<rtsp-over-websocket>`'s `controls`/`secure` attributes
 * already do: present-and-empty (`iframe`) or `"true"` means on; `"false"`, any other value, or a removed
 * attribute (`null`) means off. Exists so `iframe` no longer turns itself ON for every change -- including
 * `setAttribute('iframe', 'false')` (what the `iframe = false` setter writes) and `removeAttribute('iframe')`.
 */
export function parseBooleanAttribute(value: string | null): boolean {
  return value === '' || value === 'true';
}
