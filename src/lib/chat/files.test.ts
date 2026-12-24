import { describe, expect, it } from "vitest";
import { chatFileType, clock, viewOf } from "@/lib/chat/files";

describe("chatFileType", () => {
  it.each([
    ["Song.MP3", "", "AUDIO", "audio/mpeg"],
    ["memo.m4a", "audio/x-m4a", "AUDIO", "audio/mp4"],
    ["clip.mov", "", "VIDEO", "video/quicktime"],
    // Phones and browsers often have no name for these.
    ["notes.md", "", "DOCUMENT", "text/markdown"],
    ["slides.pptx", "application/octet-stream", "DOCUMENT", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
    // The name says video, the recorder says sound.
    ["voice-message.webm", "audio/webm;codecs=opus", "AUDIO", "audio/webm"],
    // No usable name: go by the type.
    ["content", "audio/x-flac", "AUDIO", "audio/flac"],
  ])("%s (%s) is %s", (name, claimed, kind, mime) => {
    expect(chatFileType(name, claimed)).toEqual({ kind, mime });
  });

  it.each([["setup.exe", "application/x-msdownload"], ["page.html", "text/html"], ["all.zip", "application/zip"], ["pic.svg", "image/svg+xml"]])(
    "refuses %s",
    (name, claimed) => expect(chatFileType(name, claimed)).toBeNull(),
  );
});

it("picks how a file is shown", () => {
  expect(["image/png", "video/mp4", "audio/ogg; codecs=opus", "application/pdf", "text/markdown", "application/msword"].map(viewOf)).toEqual(
    ["image", "video", "audio", "pdf", "text", "file"],
  );
});

it("writes durations", () => {
  expect([0, 75_400, 3_600_000, 3_725_000].map(clock)).toEqual(["0:00", "1:15", "1:00:00", "1:02:05"]);
});
