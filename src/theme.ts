import { createContext } from 'react';
import { defaultTheme, type Theme } from '../shared/themes';

/** Used by the header, welcome illustration, and collapsed floating companion. */
export const ThemeContext = createContext<Theme>(defaultTheme);
