import { useContext } from 'react';
import type { Theme } from '../shared/themes';
import { ThemeContext } from './theme';

const eagleIcon = new URL('../assets/themes/eagle.png', import.meta.url).href;

/** The saved theme controls the app mascot; cards can explicitly preview either theme. */
export function Bot({ theme: preview }: { theme?: Theme } = {}) {
  const current = useContext(ThemeContext);
  if ((preview ?? current) === 'eagle') {
    return <img className="eagle-icon" src={eagleIcon} alt="" aria-hidden="true" draggable={false} />;
  }
  return <span className="bot" aria-hidden="true"><i /><b /><b /></span>;
}
