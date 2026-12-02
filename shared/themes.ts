/** Theme identifiers are shared with persisted settings; never accept arbitrary CSS or asset paths. */
export const themes = ['default', 'eagle'] as const;
export type Theme = typeof themes[number];
export const isTheme = (value: unknown): value is Theme => value === 'default' || value === 'eagle';
