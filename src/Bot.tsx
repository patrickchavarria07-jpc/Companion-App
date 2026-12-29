import { useContext } from 'react';
import type { Theme } from '../shared/themes';
import { ThemeContext } from './theme';

const goldenEagleIcon = new URL('../assets/themes/golden-eagle.jpg', import.meta.url).href;
const goldenEagleShadesIcon = new URL('../assets/themes/golden-eagle-shades.jpg', import.meta.url).href;
const eagleIcon = new URL('../assets/themes/eagle.png', import.meta.url).href;
const eagleShadesIcon = new URL('../assets/themes/eagle-shades.png', import.meta.url).href;

/**
 * The saved theme controls the app mascot; cards can explicitly preview either theme.
 * `shades` swaps the eagle artwork for its sunglasses variant (Agent mode's header cue);
 * the classic robot has no shades variant and stays unchanged.
 */
export function Bot({ theme: preview, shades }: { theme?: Theme; shades?: boolean } = {}) {
  const current = useContext(ThemeContext);
  if ((preview ?? current) === 'golden-eagle') {
    return <img className="golden-eagle-icon" src={shades ? goldenEagleShadesIcon : goldenEagleIcon} alt="" aria-hidden="true" draggable={false} />;
  }
  if ((preview ?? current) === 'eagle') {
    return <img className="eagle-icon" src={shades ? eagleShadesIcon : eagleIcon} alt="" aria-hidden="true" draggable={false} />;
  }
  return <span className="bot" aria-hidden="true"><i /><b /><b /></span>;
}
