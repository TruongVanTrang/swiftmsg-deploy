import { useEffect, useRef, useState } from "react";
import { Pause, Play, LoaderCircle } from "lucide-react";
import { api } from "../../shared/api";

const SPEEDS = [1, 1.5, 2];
const DEFAULT_WAVEFORM = [
  22, 38, 52, 30, 64, 80, 48, 36, 70, 56, 40, 84, 62, 44, 34, 68, 50, 74, 42,
  28, 58, 72, 46, 32,
];

function formatDuration(sec) {
  const safe = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const m = Math.floor(safe / 60);
  const s = String(safe % 60).padStart(2, "0");
  return `${m}:${s}`;
}

export default function VoiceMessagePlayer({ attachment, token }) {
  const audioRef = useRef(null);
  const objectUrlRef = useRef(null);

  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(attachment.durationSeconds || 0);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [error, setError] = useState("");

  const bars =
    Array.isArray(attachment.waveform) && attachment.waveform.length >= 6
      ? attachment.waveform.slice(0, 32)
      : DEFAULT_WAVEFORM;

  useEffect(() => {
    const audioEl = audioRef.current;
    return () => {
      if (audioEl) {
        audioEl.pause();
        audioEl.removeAttribute("src");
      }
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, []);

  const ensureLoadedAndPlay = async () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (objectUrlRef.current) {
      if (playing) {
        audio.pause();
      } else {
        setError("");
        audio.muted = false;
        audio.volume = 1;
        audio.playbackRate = SPEEDS[speedIdx];
        try {
          await audio.play();
        } catch (err) {
          setError(err?.message || "Không thể phát âm thanh");
        }
      }
      return;
    }

    setLoading(true);
    setError("");
    try {
      const response = await fetch(
        (api.defaults.baseURL || "/api") +
          "/attachments/" +
          attachment._id +
          "/content",
        { headers: { Authorization: "Bearer " + token } },
      );
      if (!response.ok) throw new Error("Không thể tải đoạn ghi âm");
      const rawBlob = await response.blob();
      if (!rawBlob.size) throw new Error("Tệp ghi âm trống");
      const typedBlob = new Blob([rawBlob], {
        type: attachment.mimeType || rawBlob.type || "audio/webm",
      });
      const url = URL.createObjectURL(typedBlob);
      objectUrlRef.current = url;
      audio.src = url;
      audio.muted = false;
      audio.volume = 1;
      audio.playbackRate = SPEEDS[speedIdx];
      audio.load();
      await audio.play();
    } catch (err) {
      setError(err?.message || "Lỗi phát âm thanh");
    } finally {
      setLoading(false);
    }
  };

  const handleSeek = (e) => {
    const audio = audioRef.current;
    if (!audio || !duration || !objectUrlRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    try {
      audio.currentTime = ratio * duration;
      setCurrentTime(ratio * duration);
    } catch {
      // Một số tệp webm chưa có seekable index
    }
  };

  const cycleSpeed = () => {
    const nextIdx = (speedIdx + 1) % SPEEDS.length;
    setSpeedIdx(nextIdx);
    if (audioRef.current) {
      audioRef.current.playbackRate = SPEEDS[nextIdx];
    }
  };

  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <div className="zvoice-player" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="zvoice-play-btn"
        aria-label={playing ? "Tạm dừng" : "Phát tin nhắn thoại"}
        disabled={loading}
        onClick={ensureLoadedAndPlay}
      >
        {loading ? (
          <LoaderCircle size={16} className="spin" />
        ) : playing ? (
          <Pause size={16} />
        ) : (
          <Play size={16} />
        )}
      </button>

      <div className="zvoice-track">
        <div
          className="zvoice-bars"
          role="slider"
          aria-label="Tiến độ phát âm thanh"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          onClick={handleSeek}
        >
          {bars.map((height, idx) => {
            const filled = (idx + 0.5) / bars.length <= progress;
            return (
              <span
                key={idx}
                className={`zvoice-bar ${filled ? "is-filled" : ""}`}
                style={{ height: `${Math.max(18, Math.min(100, height))}%` }}
              />
            );
          })}
        </div>
        <div className="zvoice-meta">
          <span>
            {playing || currentTime > 0
              ? `${formatDuration(currentTime)} / ${formatDuration(duration)}`
              : formatDuration(duration)}
          </span>
          {error && <span className="zvoice-error">{error}</span>}
        </div>
      </div>

      <button
        type="button"
        className="zvoice-speed-btn"
        title="Đổi tốc độ phát"
        onClick={cycleSpeed}
      >
        {SPEEDS[speedIdx]}x
      </button>

      <audio
        ref={audioRef}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onError={() => setError("Trình duyệt không phát được định dạng này")}
      />
    </div>
  );
}
