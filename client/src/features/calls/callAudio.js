// Tiện ích Web Audio cho khử tiếng ồn (High-pass + Low-pass + DynamicsCompressor)
// và đo mức âm thanh micro trực tiếp + nhạc chuông cuộc gọi đến

export function createCallAudioPipeline(rawStream, initialNoiseSuppression = true) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx || !rawStream?.getAudioTracks?.().length) {
    return {
      outputTrack: rawStream?.getAudioTracks?.()[0] || null,
      setNoiseSuppression: async () => {},
      getLevel: () => 0,
      dispose: () => {},
    };
  }

  const ctx = new AudioCtx();
  const source = ctx.createMediaStreamSource(rawStream);

  // Bộ lọc cắt tiếng ù tần số thấp (quạt, điều hòa, xe cộ < 110Hz)
  const highpass = ctx.createBiquadFilter();
  highpass.type = "highpass";
  highpass.frequency.value = initialNoiseSuppression ? 110 : 20;

  // Bộ lọc cắt tiếng rít tần số cao (> 7200Hz)
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = initialNoiseSuppression ? 7200 : 20000;

  // Bộ nén động ổn định âm lượng giọng nói
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = initialNoiseSuppression ? -34 : -10;
  compressor.knee.value = 24;
  compressor.ratio.value = initialNoiseSuppression ? 6 : 1;
  compressor.attack.value = 0.005;
  compressor.release.value = 0.12;

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 256;
  const freqData = new Uint8Array(analyser.frequencyBinCount);

  const destination = ctx.createMediaStreamDestination();

  source.connect(highpass);
  highpass.connect(lowpass);
  lowpass.connect(compressor);
  compressor.connect(analyser);
  analyser.connect(destination);

  const rawAudioTrack = rawStream.getAudioTracks()[0];

  return {
    outputTrack: destination.stream.getAudioTracks()[0] || rawAudioTrack,
    async setNoiseSuppression(enabled) {
      highpass.frequency.setTargetAtTime(enabled ? 110 : 20, ctx.currentTime, 0.03);
      lowpass.frequency.setTargetAtTime(enabled ? 7200 : 20000, ctx.currentTime, 0.03);
      compressor.threshold.setTargetAtTime(enabled ? -34 : -10, ctx.currentTime, 0.03);
      compressor.ratio.setTargetAtTime(enabled ? 6 : 1, ctx.currentTime, 0.03);
      try {
        await rawAudioTrack?.applyConstraints?.({
          noiseSuppression: enabled,
          echoCancellation: true,
          autoGainControl: enabled,
        });
      } catch {
        // Một số thiết bị không cho applyConstraints động nhưng Web Audio filter vẫn hoạt động
      }
    },
    getLevel() {
      analyser.getByteFrequencyData(freqData);
      let sum = 0;
      for (let i = 0; i < freqData.length; i++) sum += freqData[i];
      return Math.min(100, Math.round((sum / freqData.length / 128) * 100));
    },
    dispose() {
      try {
        source.disconnect();
        destination.stream.getTracks().forEach((t) => t.stop());
        ctx.close();
      } catch {
        // Bỏ qua nếu AudioContext đã đóng
      }
    },
  };
}

export function startIncomingRingtone() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return () => {};
  let stopped = false;
  let ctx;
  try {
    ctx = new AudioCtx();
  } catch {
    return () => {};
  }

  const playBurst = () => {
    if (stopped || !ctx || ctx.state === "closed") return;
    const now = ctx.currentTime;
    const notes = [659.25, 783.99, 987.77]; // E5 -> G5 -> B5 dịu nhẹ kiểu Zalo
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.16 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.26);
    });
  };

  playBurst();
  const interval = setInterval(playBurst, 2400);
  return () => {
    stopped = true;
    clearInterval(interval);
    try {
      ctx?.close();
    } catch {
      // ignore
    }
  };
}
