/*
 * Famora "Family Almanac" palette — a deliberate mirror of the web token
 * contract in src/app/globals.css. Keep the two in step role-for-role:
 *
 *   native       web variable
 *   ----------   ---------------------
 *   background   --background
 *   surface      --card
 *   text         --foreground
 *   muted        --muted-foreground
 *   line         --border
 *   primary      --primary            (evergreen ink accent)
 *   onPrimary    --primary-foreground
 *   tint         --accent             (selected / quiet surfaces)
 *   onTint       --accent-foreground
 *   subtle       --secondary
 *   input        --card + --input border
 *   danger       --destructive
 *   onDanger     --destructive-foreground
 *   success      --success
 *   warning      --warning
 *
 * `scrim` (behind sheets) is native only.
 */
const light = {
  dark: false,
  background: '#f5f5f1',
  surface: '#ffffff',
  text: '#242923',
  muted: '#646c63',
  line: '#e0e2da',
  primary: '#3f684f',
  onPrimary: '#ffffff',
  tint: '#e7eee7',
  onTint: '#294b35',
  subtle: '#ecede8',
  input: '#ffffff',
  inputLine: '#c8cdc4',
  danger: '#a7443d',
  onDanger: '#ffffff',
  success: '#3f684f',
  warning: '#8a5a14',
  scrim: '#141813aa',
  fontScale: 1,
  reducedMotion: false,
  compact: false,
};
export type Palette = typeof light;
const dark: Palette = {
  dark: true,
  background: '#171a18',
  surface: '#1f2420',
  text: '#e7e9e4',
  muted: '#aab2a9',
  line: '#363d37',
  primary: '#a7c4aa',
  onPrimary: '#17231a',
  tint: '#2c3a2f',
  onTint: '#dce9dc',
  subtle: '#2a302b',
  input: '#1f2420',
  inputLine: '#4a554b',
  danger: '#e58c83',
  onDanger: '#2a1210',
  success: '#a7c4aa',
  warning: '#e2b46a',
  scrim: '#141813aa',
  fontScale: 1,
  reducedMotion: false,
  compact: false,
};

/** Mirrors the `data-high-contrast` rules in globals.css. */
const contrast = {
  light: {
    text: '#101410',
    muted: '#3b423b',
    line: '#8a9288',
    inputLine: '#59625a',
    primary: '#2c4d38',
    onTint: '#1d3826',
  },
  dark: {
    text: '#ffffff',
    muted: '#d6dcd5',
    line: '#8d978e',
    inputLine: '#a3ada4',
    primary: '#c3dcc5',
  },
} satisfies Record<string, Partial<Palette>>;

export function buildPalette({
  isDark = false,
  highContrast = false,
  largerText = false,
  reducedMotion = false,
  compact = false,
} = {}): Palette {
  return {
    ...(isDark ? dark : light),
    ...(highContrast ? (isDark ? contrast.dark : contrast.light) : null),
    fontScale: largerText ? 1.15 : 1,
    reducedMotion,
    compact,
  };
}
