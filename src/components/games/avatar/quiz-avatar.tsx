import { memo } from "react";

import { AVATAR_VIEWBOX, avatarLayers, type AvatarConfig, type AvatarShape, type AvatarVariant, type AvatarView } from "@/lib/games/avatar";
import { cn } from "@/lib/utils";

function Shape({ shape }: { shape: AvatarShape }) {
  const paint = {
    fill: shape.fill ?? "none",
    stroke: shape.stroke,
    strokeWidth: shape.strokeWidth,
    opacity: shape.opacity,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  switch (shape.kind) {
    case "path":
      return <path d={shape.d} {...paint} />;
    case "circle":
      return <circle cx={shape.cx} cy={shape.cy} r={shape.r} {...paint} />;
    case "ellipse":
      return <ellipse cx={shape.cx} cy={shape.cy} rx={shape.rx} ry={shape.ry} {...paint} />;
    case "rect":
      return <rect x={shape.x} y={shape.y} width={shape.width} height={shape.height} rx={shape.rx} {...paint} />;
  }
}

/**
 * A Quizora character drawn from its option IDs (src/lib/games/avatar), the
 * same layers the Android app draws. `bust` is head and shoulders for chips
 * and leaderboards; `full` is the whole character.
 */
export const QuizAvatar = memo(function QuizAvatar({
  avatar,
  variant = "bust",
  view = "front",
  size,
  title,
  className,
}: {
  avatar: AvatarConfig;
  variant?: AvatarVariant;
  view?: AvatarView;
  /** Width in px; the height follows the variant's proportions. */
  size?: number;
  /** Accessible name; decorative (hidden) when omitted. */
  title?: string;
  className?: string;
}) {
  const [, , w, h] = AVATAR_VIEWBOX[variant].split(" ").map(Number);
  return (
    <svg
      viewBox={AVATAR_VIEWBOX[variant]}
      width={size}
      height={size ? (size * h) / w : undefined}
      className={cn("block shrink-0", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {avatarLayers(avatar, variant, view).map((shape, i) => (
        <Shape key={i} shape={shape} />
      ))}
    </svg>
  );
});
