import { describe, expect, it } from "vitest";

import { imageSize } from "@/lib/games/image-size";

const pad = (bytes: number[]) => Uint8Array.from([...bytes, ...new Array(Math.max(0, 40 - bytes.length)).fill(0)]);
const text = (s: string) => [...s].map((c) => c.charCodeAt(0));

describe("imageSize", () => {
  it("reads PNG, GIF, JPEG and WebP headers", () => {
    expect(imageSize(pad([0x89, ...text("PNG"), 13, 10, 26, 10, 0, 0, 0, 13, ...text("IHDR"), 0, 0, 2, 0, 0, 0, 1, 0]))).toEqual({ width: 512, height: 256 });
    expect(imageSize(pad([...text("GIF89a"), 0x40, 1, 0xf0, 0]))).toEqual({ width: 320, height: 240 });
    expect(imageSize(pad([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 1, 0, 2, 0]))).toEqual({ width: 512, height: 256 });
    expect(imageSize(pad([...text("RIFF"), 0, 0, 0, 0, ...text("WEBPVP8X"), 10, 0, 0, 0, 0, 0, 0, 0, 0xff, 1, 0, 0xff, 0, 0]))).toEqual({ width: 512, height: 256 });
  });
  it("gives up on anything else", () => {
    expect(imageSize(pad(text("<svg>")))).toBeNull();
    expect(imageSize(Uint8Array.from([0xff, 0xd8]))).toBeNull();
  });
});
