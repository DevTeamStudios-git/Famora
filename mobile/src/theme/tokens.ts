import type { TextStyle } from 'react-native';

/*
 * Layout tokens for the Android app. Colors live in `palette.ts`; game stage
 * and answer colors live in `games/theme.ts`. New screens take every spacing,
 * radius and text size from here.
 */

/** Spacing scale. `lg` is also the screen gutter; `xl` separates sections. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/**
 * chip: chips, thumbnails · control: inputs, buttons · card: grouped surfaces
 * panel: bottom sheets · full: avatars, pills, FAB
 */
export const radius = { chip: 8, control: 12, card: 16, panel: 24, full: 999 } as const;

/** Smallest touch target, in dp. Compact density never goes below it. */
export const TARGET = 48;

/** The only raised surfaces: everything else is flat. */
export const elevation = { fab: 4, sheet: 8 } as const;

/** Keeps lines readable on tablets. */
export const CONTENT_WIDTH = 720;
export const SHEET_WIDTH = 560;

export const type = {
  title: { fontSize: 24, lineHeight: 30, fontWeight: '600' },
  heading: { fontSize: 17, lineHeight: 24, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
  secondary: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
} as const;
export type TypeRole = keyof typeof type;

/** A text role at the member's text size. */
export function typeStyle(role: TypeRole, fontScale: number): TextStyle {
  const { fontSize, lineHeight, fontWeight } = type[role];
  return {
    fontSize: fontSize * fontScale,
    lineHeight: lineHeight * fontScale,
    fontWeight,
  };
}
