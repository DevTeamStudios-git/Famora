import { OWN_FILE_BYTES, OWN_MS, OWN_RATE, PART_BYTES, ownSoundRecords, partData, readOwnSound, soundName, type OwnSound } from "@/lib/tools/clock";
import { decodeSound, encodeSound, fromParts, levelSound, toParts } from "@/lib/tools/clock/codec";
import type { ToolStore } from "@/lib/tools/store";

const LONGEST = (OWN_MS / 1000) * OWN_RATE;
/** Null while it is not here, or no longer. */
export async function loadOwnSound(store: ToolStore, sound: OwnSound): Promise<Float32Array<ArrayBuffer> | null> {
  const info = readOwnSound(await store.get(sound.slice(4)));
  if (!info) return null;
  const parts = (await Promise.all(info.parts.map((id) => store.get(id)))).map(partData);
  return parts.every((part) => part !== null) ? decodeSound(fromParts(parts)) : null;
}

export class SoundError extends Error {}
/** Takes in a file of the member. The browser reads it, and only plain sound is kept. */
export async function addOwnSound(store: ToolStore, file: File): Promise<{ sound: OwnSound; cut: boolean }> {
  if (file.size > OWN_FILE_BYTES) throw new SoundError("This file is too large.");
  let audio: AudioBuffer;
  try {
    // Reads at the rate we save, so the browser does the converting.
    audio = await new OfflineAudioContext(1, 1, OWN_RATE).decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new SoundError("This file is not a sound Famora can read.");
  }
  // At least a second, or a short beep turns into a rattle.
  const samples = new Float32Array(Math.max(OWN_RATE, Math.min(audio.length, LONGEST)));
  for (let channel = 0; channel < audio.numberOfChannels; channel++) {
    const from = audio.getChannelData(channel);
    for (let i = 0; i < Math.min(samples.length, from.length); i++) samples[i] += from[i] / audio.numberOfChannels;
  }
  if (!levelSound(samples, OWN_RATE)) throw new SoundError("There is no sound in this file.");
  const id = crypto.randomUUID();
  await store.edit(ownSoundRecords(id, soundName(file.name), Math.round((samples.length / OWN_RATE) * 1000), toParts(encodeSound(samples), PART_BYTES), Date.now()));
  return { sound: `own:${id}`, cut: audio.length > LONGEST };
}
