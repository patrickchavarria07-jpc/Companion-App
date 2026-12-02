# Theme artwork

`eagle.png` is prepared from the user-provided `image_4e370862.jpg`, replacing the previous Agila Eagle theme artwork. The connected outer white background (including light JPEG edge pixels) was made transparent without removing the interior cream details. The artwork was cropped and resized to fit within 368 × 368 pixels, centered on a 384 × 384 transparent canvas. The supplied design and interior colors were retained; no image-generation service was used. Only the icon changed; the existing Earth & gold theme palette is unchanged.

The renderer bundles this file locally, and Electron also includes it via the existing `assets/**` packaging rule for runtime window/tray icons. Keep the file at this path when packaging. The original installer/desktop shortcut icon (`assets/icon.png`) is intentionally unchanged.
