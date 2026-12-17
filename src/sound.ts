export type Take = {
  file: File;
  name: string;
  buffer: AudioBuffer;
  start: number;
  end: number;
  gain: number;
  fadeIn: number;
  fadeOut: number;
  gate: number;
};
export const hz = 48000;
export async function readTake(file: File): Promise<Take> {
  const buffer = await new OfflineAudioContext(2, 1, hz).decodeAudioData(
    await file.arrayBuffer(),
  );
  return {
    file,
    name: file.name,
    buffer,
    start: 0,
    end: buffer.duration,
    gain: 100,
    fadeIn: 0,
    fadeOut: 0,
    gate: 0,
  };
}
export function mix(takes: Take[], normalize: boolean, mono: boolean) {
  const channels = mono ? 1 : 2;
  const segments = takes.map((t) => ({
    t,
    from: Math.round(t.start * hz),
    length: Math.round(t.end * hz) - Math.round(t.start * hz),
  }));
  const frames = segments.reduce((n, s) => n + s.length, 0);
  if (frames * channels > 65000000)
    throw Error("This mix is too large for the local editor.");
  const samples = new Float32Array(frames * channels);
  let at = 0,
    peak = 0;
  for (const { t, from, length } of segments) {
    const left = t.buffer.getChannelData(0),
      right = t.buffer.getChannelData(t.buffer.numberOfChannels > 1 ? 1 : 0);
    const threshold = t.gate ? 10 ** (t.gate / 20) : 0;
    let envelope = 0,
      gate = threshold ? 0 : 1;
    for (let j = 0; j < length; j++) {
      const l = left[from + j],
        r = right[from + j];
      if (threshold) {
        envelope = Math.max(Math.abs(l), Math.abs(r), envelope * 0.999);
        gate +=
          ((envelope >= threshold ? 1 : 0) - gate) *
          (envelope >= threshold ? 0.035 : 0.002);
      }
      const scale =
        ((gate * t.gain) / 100) *
        Math.min(
          1,
          t.fadeIn ? j / (hz * t.fadeIn) : 1,
          t.fadeOut ? (length - 1 - j) / (hz * t.fadeOut) : 1,
        );
      if (mono) {
        samples[at++] = (l + r) * 0.5 * scale;
        peak = Math.max(peak, Math.abs(samples[at - 1]));
      } else {
        samples[at++] = l * scale;
        samples[at++] = r * scale;
        peak = Math.max(peak, Math.abs(l * scale), Math.abs(r * scale));
      }
    }
  }
  const out = new ArrayBuffer(samples.length * 2 + 44),
    v = new DataView(out);
  function word(offset: number, s: string) {
    new Uint8Array(out, offset, s.length).set(new TextEncoder().encode(s));
  }
  word(0, "RIFF");
  v.setUint32(4, out.byteLength - 8, true);
  word(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, channels, true);
  v.setUint32(24, hz, true);
  v.setUint32(28, hz * channels * 2, true);
  v.setUint16(32, channels * 2, true);
  v.setUint16(34, 16, true);
  word(36, "data");
  v.setUint32(40, out.byteLength - 44, true);
  const gain = normalize && peak ? 0.95 / peak : 1;
  for (let i = 0; i < samples.length; i++)
    v.setInt16(
      44 + i * 2,
      Math.round(Math.max(-1, Math.min(1, samples[i] * gain)) * 32767),
      true,
    );
  return {
    file: new File([out], "ByteForge-mix.wav", { type: "audio/wav" }),
    clipping: peak * gain > 1,
  };
}
