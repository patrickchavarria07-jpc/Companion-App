/** Theme identifiers are shared with persisted settings; never accept arbitrary CSS or asset paths. */
export const themes = ['default', 'eagle', 'golden-eagle'] as const;
export type Theme = typeof themes[number];
export const defaultTheme: Theme = 'golden-eagle';
export const isTheme = (value: unknown): value is Theme => typeof value === 'string' && (themes as readonly string[]).includes(value);
