// Original illustrations for the title templates: flat shapes in the slide's
// own ink, so they follow any background and theme.

import type { TitleTemplate } from "@/lib/games/builder/slides";

const line = { fill: "none", stroke: "currentColor", strokeWidth: 5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

const ART: Record<TitleTemplate, React.ReactNode> = {
  // Two answer cards under a moon.
  night: (
    <>
      <path d="M170 26a34 34 0 1 0 22 58 27 27 0 0 1-22-58z" fill="var(--play-amber)" />
      <g transform="rotate(-10 70 110)">
        <rect x="34" y="66" width="66" height="88" rx="12" fill="var(--play-coral)" />
        <path d="M54 112l10 10 18-22" {...line} stroke="#fff" />
      </g>
      <g transform="rotate(9 130 120)">
        <rect x="98" y="76" width="66" height="88" rx="12" fill="var(--play-teal)" />
        <circle cx="131" cy="118" r="13" {...line} stroke="#fff" />
      </g>
      <circle cx="28" cy="40" r="4" fill="currentColor" />
      <circle cx="98" cy="28" r="3" fill="currentColor" />
      <circle cx="214" cy="126" r="4" fill="currentColor" />
    </>
  ),
  // A flask, bubbling, inside an orbit.
  lab: (
    <>
      <ellipse cx="120" cy="100" rx="98" ry="36" {...line} opacity="0.45" transform="rotate(-18 120 100)" />
      <path d="M104 36h32M110 36v38l-32 62a12 12 0 0 0 11 18h62a12 12 0 0 0 11-18l-32-62V36" {...line} />
      <path d="M92 118h56l13 25a5 5 0 0 1-5 8H84a5 5 0 0 1-5-8z" fill="var(--play-amber)" />
      <circle cx="112" cy="104" r="6" fill="currentColor" />
      <circle cx="129" cy="90" r="4" fill="currentColor" />
      <circle cx="212" cy="68" r="9" fill="var(--play-coral)" />
      <circle cx="30" cy="132" r="7" fill="currentColor" />
    </>
  ),
  // A globe with a dotted route to a flag.
  atlas: (
    <>
      <circle cx="104" cy="98" r="62" {...line} />
      <path d="M42 98h124M104 36c-34 34-34 90 0 124M104 36c34 34 34 90 0 124" {...line} opacity="0.5" />
      <path d="M70 124c30 14 62 2 84-38" {...line} strokeDasharray="1 13" stroke="var(--play-amber)" strokeWidth="7" />
      <path d="M160 84V34" {...line} />
      <path d="M160 36l38 12-38 14z" fill="var(--play-coral)" />
      <circle cx="68" cy="122" r="8" fill="var(--play-amber)" />
    </>
  ),
  // A cup with ribbons.
  cup: (
    <>
      <path d="M78 38h84v38a42 42 0 0 1-84 0z" fill="var(--play-coral)" />
      <path d="M78 50H52c0 28 12 40 34 42M162 50h26c0 28-12 40-34 42" {...line} />
      <path d="M120 118v24M92 154h56" {...line} />
      <path d="M120 54l6 13 14 2-10 10 2 14-12-7-12 7 2-14-10-10 14-2z" fill="#fff" />
      <path d="M26 30l10 14M214 30l-10 14M34 122l12-8M206 122l-12-8" {...line} opacity="0.6" />
    </>
  ),
};

export function TitleArt({ template, className }: { template: TitleTemplate; className?: string }) {
  return (
    <svg viewBox="0 0 240 176" className={className} aria-hidden>
      {ART[template]}
    </svg>
  );
}
