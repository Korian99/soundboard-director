// Fits a loop buffer to a whole number of bars on the sample grid.
// Pure audio logic, no UI. Mirrors what the native (Oboe) port will do.

/**
 * @param {BaseAudioContext} ctx  context used to allocate the new buffer
 * @param {AudioBuffer} buffer    decoded loop (at the context sample rate)
 * @param {number} barSamples     exact bar length in samples
 * @returns {{buffer: AudioBuffer, bars: number, offPercent: number}}
 */
export function fitLoopBuffer(ctx, buffer, barSamples) {
  const length = buffer.length;
  const bars = Math.max(1, Math.round(length / barSamples));
  const target = bars * barSamples;
  const offPercent = (Math.abs(length - target) / target) * 100;
  if (length === target) return { buffer, bars, offPercent: 0 };

  const out = ctx.createBuffer(buffer.numberOfChannels, target, buffer.sampleRate);
  const copy = Math.min(length, target);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    // Trim the extra tail, or pad the missing tail with silence.
    out.getChannelData(ch).set(buffer.getChannelData(ch).subarray(0, copy));
  }
  return { buffer: out, bars, offPercent };
}
