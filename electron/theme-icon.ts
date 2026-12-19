import { nativeImage } from 'electron';
import { join } from 'node:path';
import type { Theme } from '../shared/themes';
import { renderBotPng } from './icon';

/** Assets are bundled beside dist-electron; a missing eagle safely falls back to the robot. */
export function themeIcon(theme: Theme, size: number) {
  if (theme === 'eagle' || theme === 'golden-eagle') {
    const asset = theme === 'eagle' ? 'eagle.png' : 'golden-eagle.jpg';
    const image = nativeImage.createFromPath(join(__dirname, '../../assets/themes', asset));
    if (!image.isEmpty()) return image.resize({ width: size, height: size });
  }
  return nativeImage.createFromBuffer(renderBotPng(size));
}
