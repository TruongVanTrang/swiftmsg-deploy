// Tiện ích âm thanh cho cuộc gọi:
// 1. Giữ nguyên raw mic track chuẩn WebRTC (không bị kẹt AudioContext suspended / không phá AEC phần cứng)
//    kèm áp dụng constraints khử tiếng ồn phần cứng + Analyser đo mức voice meter.
// 2. Bộ trộn & ghi âm đa nguồn (local mic + tất cả remote peer audio) để gửi cho AI chép lời & tóm tắt chi tiết.
// 3. Nhạc chuông cuộc gọi đến.

export function createCallAudioPipeline(rawStream, initialNoiseSuppression = true) {
  const rawAudioTrack = rawStream?.getAudioTracks?.()[0] || null;

  const applyHardwareConstraints = async (enabled) => {
    if (!rawAudioTrack?.applyConstraints) return;
    try {
      await rawAudioTrack.applyConstraints({
        noiseSuppression: enabled,
        echoCancellation: true,
        autoGainControl: enabled,
      });
    } catch {
      // Một số trình duyệt/thiết bị không cho applyConstraints động
    }
  };

  if (rawAudioTrack) {
    applyHardwareConstraints(initialNoiseSuppression);
  }

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx || !rawAudioTrack) {
    return {
      outputTrack: rawAudioTrack,
      resume: async () => {},
      setNoiseSuppression: applyHardwareConstraints,
      getLevel: () => 0,
      dispose: () => {},
    };
  }

  let ctx = null;
  let source = null;
  let analyser = null;
  let freqData = null;

  try {
    ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    const meterStream = new MediaStream([rawAudioTrack]);
    source = ctx.createMediaStreamSource(meterStream);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    freqData = new Uint8Array(analyser.frequencyBinCount);
    source.connect(analyser);
  } catch {
    // Nếu không tạo được AudioContext đo mức âm thanh thì vẫn phát tiếng micro bình thường
    ctx = null;
  }

  return {
    // Luôn dùng trực tiếp rawAudioTrack để WebRTC giữ nguyên Echo Cancellation phần cứng
    // và tuyệt đối không bao giờ bị im lặng khi AudioContext ở trạng thái suspended!
    outputTrack: rawAudioTrack,
    async resume() {
      if (ctx && ctx.state === "suspended") {
        try {
          await ctx.resume();
        } catch {
          // ignore
        }
      }
    },
    async setNoiseSuppression(enabled) {
      await applyHardwareConstraints(enabled);
    },
    getLevel() {
      if (!analyser || !freqData || !rawAudioTrack.enabled) return 0;
      if (ctx && ctx.state === "suspended") return 0;
      analyser.getByteFrequencyData(freqData);
      let sum = 0;
      for (let i = 0; i < freqData.length; i++) sum += freqData[i];
      return Math.min(100, Math.round((sum / freqData.length / 128) * 100));
    },
    dispose() {
      try {
        source?.disconnect();
        ctx?.close();
      } catch {
        // Bỏ qua nếu AudioContext đã đóng
      }
    },
  };
}

function pickSupportedAudioMime() {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "";
}

/**
 * Trộn toàn bộ luồng âm thanh trong cuộc gọi (Micro của bạn + âm thanh tất cả thành viên từ xa)
 * rồi ghi bằng MediaRecorder bitrate thấp (32kbps) để gửi cho AI lập biên bản chi tiết.
 */
export function createCallAudioRecorder() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const supported = Boolean(AudioCtx && typeof MediaRecorder !== "undefined");
  if (!supported) {
    return {
      supported: false,
      addStream: () => {},
      removeStream: () => {},
      start: () => false,
      pause: () => {},
      resume: () => {},
      flushBlob: async () => null,
      dispose: () => {},
    };
  }

  let ctx = null;
  let destination = null;
  const sourceNodes = new Map();
  let recorder = null;
  let chunks = [];
  let mimeType = pickSupportedAudioMime();
  let recordingActive = false;
  let disposed = false;

  const ensureContext = () => {
    if (disposed) return false;
    if (!ctx) {
      ctx = new AudioCtx();
      destination = ctx.createMediaStreamDestination();
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return true;
  };

  const attachMediaRecorder = () => {
    if (!ensureContext() || !destination) return false;
    try {
      const options = { audioBitsPerSecond: 32000 };
      if (mimeType) options.mimeType = mimeType;
      recorder = new MediaRecorder(destination.stream, options);
      chunks = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunks.push(e.data);
        }
      };
      recorder.start(2000);
      recordingActive = true;
      return true;
    } catch {
      recorder = null;
      recordingActive = false;
      return false;
    }
  };

  const addStream = (key, stream) => {
    if (disposed || !stream) return;
    const audioTracks = stream
      .getAudioTracks?.()
      .filter((t) => t.readyState === "live");
    if (!audioTracks || !audioTracks.length) return;
    if (!ensureContext() || !destination) return;

    const existing = sourceNodes.get(key);
    const trackSig = audioTracks.map((t) => t.id).join(",");
    if (existing && existing.trackSig === trackSig) return;
    if (existing) {
      try {
        existing.node.disconnect();
      } catch {
        // ignore
      }
      sourceNodes.delete(key);
    }

    try {
      const audioOnly = new MediaStream(audioTracks);
      const node = ctx.createMediaStreamSource(audioOnly);
      node.connect(destination);
      sourceNodes.set(key, { node, trackSig });
    } catch {
      // ignore invalid stream source
    }
  };

  const removeStream = (key) => {
    const existing = sourceNodes.get(key);
    if (!existing) return;
    try {
      existing.node.disconnect();
    } catch {
      // ignore
    }
    sourceNodes.delete(key);
  };

  const start = () => {
    if (disposed) return false;
    if (recorder && recorder.state === "recording") return true;
    if (recorder && recorder.state === "paused") {
      try {
        recorder.resume();
        recordingActive = true;
        return true;
      } catch {
        // fall through to recreate
      }
    }
    return attachMediaRecorder();
  };

  const pause = () => {
    if (recorder && recorder.state === "recording") {
      try {
        recorder.pause();
        recordingActive = false;
      } catch {
        // ignore
      }
    }
  };

  const resume = () => {
    if (ctx && ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    if (recorder && recorder.state === "paused") {
      try {
        recorder.resume();
        recordingActive = true;
      } catch {
        // ignore
      }
    } else if (!recorder) {
      attachMediaRecorder();
    }
  };

  const flushBlob = async ({ restartAfter = false } = {}) => {
    const current = recorder;
    if (!current || current.state === "inactive") {
      if (!chunks.length) return null;
      const blob = new Blob(chunks, { type: mimeType || "audio/webm" });
      chunks = [];
      if (restartAfter && !disposed) attachMediaRecorder();
      return blob.size > 1024 ? blob : null;
    }

    const blob = await new Promise((resolve) => {
      const finish = () => {
        const finalType = current.mimeType || mimeType || "audio/webm";
        const result = new Blob(chunks, { type: finalType });
        chunks = [];
        recorder = null;
        recordingActive = false;
        resolve(result.size > 1024 ? result : null);
      };
      current.addEventListener("stop", finish, { once: true });
      try {
        current.stop();
      } catch {
        finish();
      }
    });

    if (restartAfter && !disposed) {
      attachMediaRecorder();
    }
    return blob;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    recordingActive = false;
    try {
      if (recorder && recorder.state !== "inactive") recorder.stop();
    } catch {
      // ignore
    }
    recorder = null;
    chunks = [];
    for (const entry of sourceNodes.values()) {
      try {
        entry.node.disconnect();
      } catch {
        // ignore
      }
    }
    sourceNodes.clear();
    try {
      destination?.stream?.getTracks?.().forEach((t) => t.stop());
      ctx?.close();
    } catch {
      // ignore
    }
    destination = null;
    ctx = null;
  };

  return {
    supported: true,
    isActive: () => recordingActive,
    addStream,
    removeStream,
    start,
    pause,
    resume,
    flushBlob,
    dispose,
  };
}

export function startIncomingRingtone() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return () => {};
  let stopped = false;
  let ctx;
  try {
    ctx = new AudioCtx();
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
  } catch {
    return () => {};
  }

  const playBurst = () => {
    if (stopped || !ctx || ctx.state === "closed") return;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const notes = [659.25, 783.99, 987.77]; // E5 -> G5 -> B5 dịu nhẹ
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
