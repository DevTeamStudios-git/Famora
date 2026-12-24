/**
 * Plain JavaScript because it reads a web file, and the app has no Node types.
 *
 * @format
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { buildPalette } from '../src/theme/palette';

test('the palette mirrors the web colors, in every theme', () => {
  const css = readFileSync(join(__dirname, '../../src/app/globals.css'), 'utf8');
  const block = selector => {
    const start = css.indexOf(`${selector} {`);
    expect(start).toBeGreaterThan(-1);
    const body = css.slice(start, css.indexOf('}', start));
    return Object.fromEntries(
      [...body.matchAll(/--([\w-]+):\s*(#\w+);/g)].map(match => [match[1], match[2]]),
    );
  };
  const roles = [
    ['background', 'background'],
    ['surface', 'card'],
    ['text', 'foreground'],
    ['muted', 'muted-foreground'],
    ['line', 'border'],
    ['primary', 'primary'],
    ['onPrimary', 'primary-foreground'],
    ['tint', 'accent'],
    ['onTint', 'accent-foreground'],
    ['subtle', 'secondary'],
    ['input', 'card'],
    ['inputLine', 'input'],
    ['danger', 'destructive'],
    ['onDanger', 'destructive-foreground'],
    ['success', 'success'],
    ['warning', 'warning'],
  ];
  const light = block(':root');
  const dark = block('\n.dark');
  const cases = [
    [{}, light],
    [{ isDark: true }, dark],
    [{ highContrast: true }, { ...light, ...block('html[data-high-contrast="true"]') }],
    [
      { isDark: true, highContrast: true },
      { ...dark, ...block('html.dark[data-high-contrast="true"]') },
    ],
  ];
  for (const [options, web] of cases) {
    const native = buildPalette(options);
    for (const [role, name] of roles)
      expect(`${role} ${native[role]}`).toBe(`${role} ${web[name]}`);
  }
});
