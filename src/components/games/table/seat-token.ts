import { AVATAR_COLORS, AVATAR_SHAPES } from "@/lib/games/names";

/** The shape and color a player without a picture gets, by position. */
export const seatToken = (seat: number) => `${AVATAR_SHAPES[seat % AVATAR_SHAPES.length]}-${AVATAR_COLORS[seat % AVATAR_COLORS.length]}`;
