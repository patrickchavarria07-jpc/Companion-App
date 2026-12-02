# Theme artwork

`eagle.png` is prepared from the user-provided `image_da5c0306.jpg` supplied for the Agila Eagle theme. The outer white background was made transparent, the artwork cropped, and the result resized onto a 384 × 384 transparent canvas. The eagle design and interior colors were retained; no image-generation service was used.

The renderer bundles this file locally, and Electron also includes it via the existing `assets/**` packaging rule for runtime window/tray icons. Keep the file at this path when packaging. The original installer/desktop shortcut icon (`assets/icon.png`) is intentionally unchanged.
