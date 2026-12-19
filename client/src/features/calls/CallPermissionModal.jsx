import { useCallback, useEffect, useRef, useState } from "react";
import {
  Mic,
  Video,
  VideoOff,
  AudioLines,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  LoaderCircle,
  PhoneCall,
  X,
  RotateCw,
} from "lucide-react";

export default function CallPermissionModal({
  conversation,
  callType = "audio",
  isIncoming = false,
  callerName = "",
  onCancel,
  onReady,
}) {
  const [micStatus, setMicStatus] = useState("checking"); // checking | granted | denied | missing
  const [camStatus, setCamStatus] = useState(
    callType === "video" ? "checking" : "skipped",
  );
  const [wantCamera, setWantCamera] = useState(callType === "video");
  const [noiseSuppression, setNoiseSuppression] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [audioLevel, setAudioLevel] = useState(0);
  const [readyStream, setReadyStream] = useState(null);
  const streamRef = useRef(null);
  const handedOffRef = useRef(false);
  const videoPreviewRef = useRef(null);

  const stopPreviewStream = useCallback(() => {
    if (streamRef.current && !handedOffRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const checkDevicesAndPermissions = useCallback(
    async (withVideo) => {
      stopPreviewStream();
      setReadyStream(null);
      setErrorMsg("");
      setMicStatus("checking");
      setCamStatus(withVideo ? "checking" : "skipped");

      if (!navigator.mediaDevices?.getUserMedia) {
        setMicStatus("denied");
        if (withVideo) setCamStatus("denied");
        setErrorMsg(
          "Trình duyệt không hỗ trợ truy cập Micro/Camera (cần chạy trên localhost hoặc HTTPS).",
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            noiseSuppression: true,
            echoCancellation: true,
            autoGainControl: true,
          },
          video: withVideo
            ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" }
            : false,
        });
        streamRef.current = stream;
        setReadyStream(stream);
        setMicStatus("granted");
        setCamStatus(
          withVideo && stream.getVideoTracks().length > 0 ? "granted" : "skipped",
        );
      } catch (err) {
        // Nếu gọi video thất bại vì thiếu camera, thử lại chỉ với micro để người dùng vẫn nghe gọi được
        if (withVideo) {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({
              audio: {
                noiseSuppression: true,
                echoCancellation: true,
                autoGainControl: true,
              },
              video: false,
            });
            streamRef.current = audioOnly;
            setReadyStream(audioOnly);
            setMicStatus("granted");
            setCamStatus("missing");
            setWantCamera(false);
            setErrorMsg(
              "Không tìm thấy hoặc chưa được cấp quyền Camera. Bạn vẫn có thể tiếp tục gọi thoại bằng Micro.",
            );
            return;
          } catch {
            // Cả micro cũng bị từ chối
          }
        }
        const name = err?.name || "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          setMicStatus("denied");
          if (withVideo) setCamStatus("denied");
          setErrorMsg(
            "Bạn chưa cấp quyền truy cập Micro/Camera. Hãy bấm biểu tượng ổ khóa cạnh thanh địa chỉ trình duyệt để cho phép, sau đó nhấn Kiểm tra lại.",
          );
        } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          setMicStatus("missing");
          if (withVideo) setCamStatus("missing");
          setErrorMsg(
            "Không tìm thấy thiết bị Micro/Camera trên máy. Vui lòng kết nối tai nghe hoặc micro rồi thử lại.",
          );
        } else {
          setMicStatus("denied");
          setErrorMsg(
            err?.message || "Không thể truy cập thiết bị âm thanh/hình ảnh.",
          );
        }
      }
    },
    [stopPreviewStream],
  );

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (active) checkDevicesAndPermissions(callType === "video");
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
      stopPreviewStream();
    };
  }, [callType, checkDevicesAndPermissions, stopPreviewStream]);

  // Gắn preview camera và đo âm lượng micro sống
  useEffect(() => {
    if (!readyStream) return;
    if (videoPreviewRef.current && readyStream.getVideoTracks().length > 0) {
      videoPreviewRef.current.srcObject = readyStream;
      videoPreviewRef.current.play?.().catch(() => {});
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx || !readyStream.getAudioTracks().length) return;
    let ctx;
    let rafId;
    try {
      ctx = new AudioCtx();
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      const src = ctx.createMediaStreamSource(readyStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        setAudioLevel(Math.min(100, Math.round((sum / data.length / 110) * 100)));
        rafId = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // ignore
    }
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      try {
        ctx?.close();
      } catch {
        // ignore
      }
    };
  }, [readyStream]);

  const handleStartCall = () => {
    if (!readyStream || micStatus !== "granted") return;
    handedOffRef.current = true;
    onReady({
      stream: readyStream,
      callType: wantCamera && camStatus === "granted" ? "video" : "audio",
      micOn: true,
      camOn: wantCamera && camStatus === "granted",
      noiseSuppression,
    });
  };

  const renderBadge = (status) => {
    if (status === "checking")
      return (
        <span className="zperm-pill is-checking">
          <LoaderCircle size={13} className="spin" />
          Đang kiểm tra…
        </span>
      );
    if (status === "granted")
      return (
        <span className="zperm-pill is-ok">
          <CheckCircle2 size={13} />
          Đã cấp quyền
        </span>
      );
    if (status === "skipped")
      return <span className="zperm-pill is-muted">Đang tắt</span>;
    if (status === "missing")
      return (
        <span className="zperm-pill is-err">
          <AlertCircle size={13} />
          Không tìm thấy
        </span>
      );
    return (
      <span className="zperm-pill is-err">
        <AlertCircle size={13} />
        Chưa cấp quyền
      </span>
    );
  };

  return (
    <div
      className="overlay zcall-perm-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="call-perm-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopPreviewStream();
          onCancel();
        }
      }}
    >
      <section className="dialog zcall-perm-dialog">
        <header>
          <div className="zcall-perm-head">
            <ShieldCheck size={20} />
            <div>
              <h2 id="call-perm-title">
                {isIncoming
                  ? `Kiểm tra thiết bị trước khi nghe máy`
                  : `Kiểm tra quyền trước khi gọi`}
              </h2>
              <small>
                {isIncoming && callerName
                  ? `Cuộc gọi từ ${callerName}`
                  : conversation?.name}
              </small>
            </div>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Đóng"
            onClick={() => {
              stopPreviewStream();
              onCancel();
            }}
          >
            <X size={18} />
          </button>
        </header>

        {wantCamera && camStatus === "granted" && (
          <div className="zcall-perm-video-box">
            <video ref={videoPreviewRef} autoPlay playsInline muted />
            <span className="zcall-perm-video-tag">Xem trước Camera</span>
          </div>
        )}

        <div className="zcall-perm-checks">
          <div className="zcall-perm-row">
            <div className="zcall-perm-label">
              <Mic size={17} />
              <div>
                <b>Quyền Micro (Bắt buộc)</b>
                <small>Dùng để truyền giọng nói trong cuộc gọi</small>
              </div>
            </div>
            {renderBadge(micStatus)}
          </div>

          {micStatus === "granted" && (
            <div className="zcall-mic-meter" aria-label="Mức âm thanh Micro">
              <span>Thử nói vào mic:</span>
              <div className="zcall-mic-track">
                <div
                  className="zcall-mic-fill"
                  style={{ width: `${Math.max(6, audioLevel)}%` }}
                />
              </div>
            </div>
          )}

          <div className="zcall-perm-row">
            <div className="zcall-perm-label">
              {wantCamera ? <Video size={17} /> : <VideoOff size={17} />}
              <div>
                <b>Quyền Camera</b>
                <small>
                  {wantCamera
                    ? "Bật video trực tiếp khi vào cuộc gọi"
                    : "Bắt đầu cuộc gọi thoại không bật hình ảnh"}
                </small>
              </div>
            </div>
            <div className="zcall-perm-right">
              {renderBadge(camStatus)}
              <button
                type="button"
                className="zcall-toggle-mini"
                onClick={() => {
                  const next = !wantCamera;
                  setWantCamera(next);
                  checkDevicesAndPermissions(next);
                }}
              >
                {wantCamera ? "Tắt cam" : "Bật cam"}
              </button>
            </div>
          </div>

          <label className="zcall-perm-row is-clickable">
            <div className="zcall-perm-label">
              <AudioLines size={17} />
              <div>
                <b>Khử tiếng ồn thông minh</b>
                <small>Lọc tạp âm nền, tiếng quạt &amp; vọng âm trong lúc gọi</small>
              </div>
            </div>
            <input
              type="checkbox"
              checked={noiseSuppression}
              onChange={(e) => setNoiseSuppression(e.target.checked)}
            />
          </label>
        </div>

        {errorMsg && (
          <div className="error auth-alert" role="alert">
            {errorMsg}
          </div>
        )}

        <div className="card-footer zcall-perm-footer">
          <button
            type="button"
            onClick={() => {
              stopPreviewStream();
              onCancel();
            }}
          >
            Hủy
          </button>
          {micStatus !== "granted" && (
            <button
              type="button"
              onClick={() => checkDevicesAndPermissions(wantCamera)}
            >
              <RotateCw size={14} />
              Kiểm tra lại quyền
            </button>
          )}
          <button
            type="button"
            className="primary zcall-start-btn"
            disabled={micStatus !== "granted" || !readyStream}
            onClick={handleStartCall}
          >
            <PhoneCall size={16} />
            {isIncoming ? "Vào cuộc gọi ngay" : "Bắt đầu cuộc gọi"}
          </button>
        </div>
      </section>
    </div>
  );
}
