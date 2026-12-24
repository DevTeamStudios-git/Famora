import React from 'react';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { usePlay } from './theme';

// The web hub's artwork (src/components/games/hub/hub-art.tsx), drawn for
// Famora. Decorative: the card around it carries the words.

const WIDTH = 150;
const HEIGHT = 80;

export function QuizoraArt() {
  const play = usePlay();
  const tiles = [
    [34, 18, play.coral],
    [134, 18, play.teal],
    [34, 70, play.amber],
    [134, 70, play.blue],
  ] as const;
  return (
    <Svg viewBox="0 0 240 128" width={WIDTH} height={HEIGHT}>
      {tiles.map(([x, y, fill]) => (
        <G key={fill} transform={`translate(${x} ${y})`}>
          <Rect width="72" height="42" rx="11" fill={fill} />
          <Rect x="14" y="18" width="44" height="6" rx="3" fill={play.onAccent} opacity={0.7} />
        </G>
      ))}
      <Circle cx="120" cy="65" r="25" fill={play.onAccent} />
      <Circle cx="120" cy="65" r="18" fill="none" stroke={play.amberSoft} strokeWidth="6" />
      <Circle
        cx="120"
        cy="65"
        r="18"
        fill="none"
        stroke={play.amber}
        strokeWidth="6"
        strokeLinecap="round"
        strokeDasharray="76 114"
        transform="rotate(-90 120 65)"
      />
    </Svg>
  );
}

export function ChessArt() {
  const play = usePlay();
  return (
    <Svg viewBox="0 0 240 128" width={WIDTH} height={HEIGHT}>
      {Array.from({ length: 12 }, (_, i) => (
        <Rect
          key={i}
          x={24 + (i % 6) * 32}
          y={92 + Math.floor(i / 6) * 18}
          width="32"
          height="18"
          fill={(i + Math.floor(i / 6)) % 2 ? play.teal : play.onAccent}
        />
      ))}
      <G fill={play.teal} stroke={play.onAccent} strokeWidth="2.5" strokeLinejoin="round">
        <Path d="M84 8h8v8h8v8h-8v9h-8v-9h-8v-8h8z" />
        <Path d="M88 32c17-9 30 1 26 15-2 9-9 15-12 22H74c-3-7-10-13-12-22-4-14 9-24 26-15z" />
        <Path d="M72 69h32l3 13H69z" />
        <Rect x="62" y="82" width="52" height="15" rx="5" />
      </G>
      <G fill={play.onAccent} stroke={play.teal} strokeWidth="3" strokeLinejoin="round">
        <Path d="M142 66h24l5 18h-34z" />
        <Circle cx="154" cy="50" r="13" />
        <Rect x="141" y="62" width="26" height="8" rx="4" />
        <Rect x="132" y="83" width="44" height="14" rx="5" />
      </G>
    </Svg>
  );
}

export function UnoArt() {
  const play = usePlay();
  const cards = [
    { fill: play.coral, angle: -24, d: 'M-11 0a11 11 0 1 0 22 0a11 11 0 1 0-22 0z' },
    { fill: play.amber, angle: -8, d: 'M0-13 13 10h-26z' },
    { fill: play.green, angle: 8, d: 'M-10-10h20v20h-20z' },
    { fill: play.blue, angle: 24, d: 'M0-14 12 0 0 14-12 0z' },
  ];
  return (
    <Svg viewBox="0 0 240 128" width={WIDTH} height={HEIGHT}>
      {cards.map(card => (
        <G key={card.angle} transform={`rotate(${card.angle} 120 190)`}>
          <Rect x="92" y="18" width="56" height="84" rx="10" fill={card.fill} stroke={play.onAccent} strokeWidth="4" />
          <Path d={card.d} transform="translate(120 60)" fill={play.onAccent} />
          <Path d={card.d} transform="translate(103 31) scale(0.36)" fill={play.onAccent} />
        </G>
      ))}
    </Svg>
  );
}
