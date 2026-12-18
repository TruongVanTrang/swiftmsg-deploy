import { useCallback, useEffect, useRef, useState } from "react";
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  PhoneOff,
  AudioLines,
  Sparkles,
  Minimize2,
  Maximize2,
  UsersRound,
  LoaderCircle,
  Send,
  CheckCircle2,
  Radio,
  MonitorUp,
  MonitorOff,
  Eye,
  EyeOff,
  RefreshCw,
  Volume2,
  Wifi,
  AlertTriangle,
} from "lucide-react";
import { api } from "../../shared/api";
import { socket } from "../../shared/socket";
import { pushToast } from "../../shared/toastBus";
import { ProtectedImage } from "../../shared/ProtectedImage";
import { getAvatarTone, getInitials } from "../../shared/mediaUtils";
import {
  createCallAudioPipeline,
  createCallAudioRecorder,
} from "./callAudio";

const FALLBACK_ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

// Phát âm thanh người gọi từ xa độc lập với bố cục tile/thu nhỏ/trình chiếu
function RemoteAudioSink({ stream, onAutoplayBlocked }) {
  const audioRef = useRef(null);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !stream) return;
    el.srcObject = stream;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        onAutoplayBlocked?.();
      });
    }
  }, [stream, onAutoplayBlocked]);

  return (
    <audio
      ref={audioRef}
      autoPlay
      playsInline
      data-call-remote-audio="true"
      style={{ display: "none" }}
    />
  );
}

// Khung phát màn hình chia sẻ kiểu Google Meet (luôn muted vì âm thanh đã phát qua RemoteAudioSink)
function ScreenStageVideo({ stream }) {
  const videoRef = useRef(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = stream || null;
    if (stream) {
      el.play().catch(() => {});
    }
  }, [stream]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted
      data-call-remote-video="true"
      onLoadedMetadata={(e) => e.currentTarget.play().catch(() => {})}
      className="zcall-present-video"
    />
  );
}

function RemoteTile({
  participant,
  stream,
  token,
  isPresenting = false,
  compact = false,
}) {
  const videoRef = useRef(null);
  const tone = getAvatarTone(participant.userId || participant.displayName);
  const hasVideo = Boolean(
    !isPresenting &&
      participant.camOn &&
      stream?.getVideoTracks?.().some((t) => t.readyState === "live"),
  );

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !stream || !hasVideo) return;
    el.srcObject = stream;
    el.play().catch(() => {});
  }, [stream, hasVideo]);

  return (
    <div
      className={`zcall-tile ${hasVideo ? "has-video" : ""} ${compact ? "is-compact" : ""} ${
        isPresenting ? "is-presenter-tile" : ""
      }`}
    >
      {hasVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          data-call-remote-video="true"
          onLoadedMetadata={(e) => e.currentTarget.play().catch(() => {})}
          className="zcall-tile-video"
        />
      ) : (
        <div className="zcall-tile-avatar-wrap">
          <span
            className="zcall-tile-avatar"
            style={{ background: tone.bg, color: tone.fg }}
          >
            {getInitials(participant.displayName)}
            {participant.avatarKey && (
              <ProtectedImage
                path={`/users/${participant.userId}/avatar?v=${participant.avatarKey}`}
                token={token}
                alt={participant.displayName}
              />
            )}
          </span>
          {isPresenting && (
            <span className="zcall-presenter-pill">
              <MonitorUp size={11} />
              Đang trình bày
            </span>
          )}
        </div>
      )}
      <div className="zcall-tile-footer">
        <span className="zcall-tile-name">{participant.displayName}</span>
        <span className="zcall-tile-badges">
          {isPresenting && (
            <span title="Đang chia sẻ màn hình">
              <MonitorUp size={12} />
            </span>
          )}
          {participant.noiseSuppression && (
            <span title="Đang bật khử tiếng ồn">
              <AudioLines size={12} />
            </span>
          )}
          {participant.micOn ? (
            <Mic size={13} />
          ) : (
            <MicOff size={13} className="is-off" />
          )}
        </span>
      </div>
    </div>
  );
}

export default function CallModal({
  conversation,
  user,
  token,
  initialStream,
  initialCallType = "audio",
  initialMicOn = true,
  initialCamOn = false,
  initialNoiseSuppression = true,
  onEnded,
  onSummaryPosted,
}) {
  const isGroup = conversation?.type === "group";
  const conversationId = String(conversation._id);
  const myUserId = String(user._id);

  const [micOn, setMicOn] = useState(initialMicOn);
  const [camOn, setCamOn] = useState(initialCamOn);
  const [noiseSuppression, setNoiseSuppression] = useState(
    initialNoiseSuppression,
  );
  const [screenSharing, setScreenSharing] = useState(false);
  const [screenStream, setScreenStream] = useState(null);
  const [hideSelfPreview, setHideSelfPreview] = useState(false);
  const [isStageFullscreen, setIsStageFullscreen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [participants, setParticipants] = useState([]);
  const [remoteStreams, setRemoteStreams] = useState({});
  const [statusText, setStatusText] = useState("Đang kết nối cuộc gọi…");
  const [mediaConnState, setMediaConnState] = useState("idle"); // idle | connecting | connected | failed
  const [hasTurn, setHasTurn] = useState(true);
  const [audioBlocked, setAudioBlocked] = useState(false);

  // AI Ghi âm cuộc hội thoại & Tóm tắt chi tiết gửi vào nhóm
  const [aiNotesOpen, setAiNotesOpen] = useState(isGroup);
  const [speechSupported] = useState(
    () =>
      typeof window !== "undefined" &&
      Boolean(window.SpeechRecognition || window.webkitSpeechRecognition),
  );
  const [aiAudioRecording, setAiAudioRecording] = useState(() =>
    Boolean(
      isGroup &&
        typeof window !== "undefined" &&
        (window.AudioContext || window.webkitAudioContext) &&
        typeof MediaRecorder !== "undefined",
    ),
  );
  const [speechActive, setSpeechActive] = useState(isGroup && speechSupported);
  const [autoSummarizeOnEnd, setAutoSummarizeOnEnd] = useState(isGroup);
  const [transcriptLines, setTranscriptLines] = useState([]);
  const [manualNote, setManualNote] = useState("");
  const [summarizing, setSummarizing] = useState(false);
  const [summaryDone, setSummaryDone] = useState("");
  const [callError, setCallError] = useState("");

  const rawStreamRef = useRef(initialStream);
  const outboundStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const screenSharingRef = useRef(false);
  const camOnRef = useRef(initialCamOn);
  const iceServersRef = useRef(FALLBACK_ICE_SERVERS);
  const hasTurnRef = useRef(false);
  const audioPipelineRef = useRef(null);
  const callRecorderRef = useRef(null);
  const localVideoRef = useRef(null);
  const presentStageRef = useRef(null);

  // Per-peer WebRTC state maps (Perfect Negotiation + ICE Queue + Track Pool)
  const peersRef = useRef(new Map());
  const pendingCandidatesRef = useRef(new Map());
  const makingOfferRef = useRef(new Map());
  const ignoreOfferRef = useRef(new Map());
  const iceRestartedRef = useRef(new Map());
  const remoteTracksRef = useRef(new Map());

  const recognitionRef = useRef(null);
  const secondsRef = useRef(0);
  const participantsRef = useRef([]);
  const transcriptLinesRef = useRef([]);
  const hasSummarizedLatestRef = useRef(false);
  const cleanedUpRef = useRef(false);

  // Giữ ref đồng bộ để gửi biên bản tự động khi kết thúc cuộc gọi
  useEffect(() => {
    participantsRef.current = participants;
  }, [participants]);

  useEffect(() => {
    transcriptLinesRef.current = transcriptLines;
    if (transcriptLines.length > 0) {
      hasSummarizedLatestRef.current = false;
    }
  }, [transcriptLines]);

  // Bộ đếm thời gian cuộc gọi
  useEffect(() => {
    const t = setInterval(() => {
      setSeconds((s) => {
        secondsRef.current = s + 1;
        return s + 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, []);

  const unlockRemotePlayback = useCallback(() => {
    setAudioBlocked(false);
    audioPipelineRef.current?.resume?.();
    document
      .querySelectorAll("[data-call-remote-audio],[data-call-remote-video]")
      .forEach((el) => {
        el.play?.().catch(() => {});
      });
  }, []);

  const rebuildRemoteStream = useCallback((uid) => {
    const trackMap = remoteTracksRef.current.get(uid);
    if (!trackMap) return;
    const liveTracks = Array.from(trackMap.values()).filter(
      (t) => t.readyState === "live",
    );
    const fresh = new MediaStream(liveTracks);
    setRemoteStreams((prev) => ({ ...prev, [uid]: fresh }));
    if (liveTracks.some((t) => t.kind === "audio")) {
      callRecorderRef.current?.addStream?.(uid, fresh);
    }
  }, []);

  const sendOfferToPeer = useCallback(
    async (uid, pc, { iceRestart = false } = {}) => {
      if (!pc || pc.signalingState === "closed") return;
      try {
        makingOfferRef.current.set(uid, true);
        const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
        if (pc.signalingState !== "stable" && !iceRestart) return;
        await pc.setLocalDescription(offer);
        socket.emit("call.signal", {
          conversationId,
          targetUserId: uid,
          data: { sdp: pc.localDescription },
        });
      } catch {
        // ignore transient negotiation race
      } finally {
        makingOfferRef.current.set(uid, false);
      }
    },
    [conversationId],
  );

  const flushPendingCandidates = useCallback(async (uid, pc) => {
    const queue = pendingCandidatesRef.current.get(uid);
    if (!queue?.length || !pc.remoteDescription) return;
    pendingCandidatesRef.current.set(uid, []);
    for (const candidate of queue) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore stale candidate
      }
    }
  }, []);

  // Khởi tạo RTCPeerConnection với sẵn audio + video sendrecv transceiver + TURN + Perfect Negotiation
  const createPeerConnection = useCallback(
    (targetUserId) => {
      const uid = String(targetUserId);
      const existing = peersRef.current.get(uid);
      if (existing && existing.signalingState !== "closed") return existing;

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 4,
      });

      const outbound = outboundStreamRef.current;
      const audioTrack = outbound?.getAudioTracks?.()[0] || null;
      const activeScreenTrack = screenSharingRef.current
        ? screenStreamRef.current
            ?.getVideoTracks?.()
            .find((t) => t.readyState === "live") || null
        : null;
      const activeCamTrack = camOnRef.current
        ? rawStreamRef.current
            ?.getVideoTracks?.()
            .find((t) => t.readyState === "live") || null
        : null;
      const videoTrack = activeScreenTrack || activeCamTrack || null;

      // Luôn tạo sẵn cả 2 transceiver audio + video (sendrecv) từ đầu
      // để khi bật camera hoặc bấm chia sẻ màn hình chỉ cần replaceTrack tức thì!
      if (audioTrack && outbound) {
        pc.addTrack(audioTrack, outbound);
      } else {
        pc.addTransceiver("audio", { direction: "sendrecv" });
      }

      if (videoTrack && outbound) {
        pc.addTrack(videoTrack, outbound);
      } else {
        pc.addTransceiver("video", { direction: "sendrecv" });
      }

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          socket.emit("call.signal", {
            conversationId,
            targetUserId: uid,
            data: {
              candidate:
                typeof e.candidate.toJSON === "function"
                  ? e.candidate.toJSON()
                  : e.candidate,
            },
          });
        }
      };

      pc.ontrack = (e) => {
        let trackMap = remoteTracksRef.current.get(uid);
        if (!trackMap) {
          trackMap = new Map();
          remoteTracksRef.current.set(uid, trackMap);
        }
        const incomingTracks =
          e.streams?.[0]?.getTracks?.()?.length > 0
            ? e.streams[0].getTracks()
            : [e.track];

        for (const track of incomingTracks) {
          if (!track) continue;
          // Thay thế track cũ cùng kind đã ended để không giữ track chết
          for (const [tid, oldTrack] of trackMap.entries()) {
            if (oldTrack.kind === track.kind && oldTrack.readyState !== "live") {
              trackMap.delete(tid);
            }
          }
          trackMap.set(track.id, track);
          track.onunmute = () => rebuildRemoteStream(uid);
          track.onended = () => {
            trackMap.delete(track.id);
            rebuildRemoteStream(uid);
          };
        }
        rebuildRemoteStream(uid);
      };

      pc.oniceconnectionstatechange = () => {
        const st = pc.iceConnectionState;
        if (st === "connected" || st === "completed") {
          iceRestartedRef.current.set(uid, false);
          setMediaConnState("connected");
          setStatusText("Đã kết nối âm thanh & hình ảnh");
          setCallError("");
        } else if (st === "checking" || st === "new") {
          setMediaConnState((prev) => (prev === "connected" ? prev : "connecting"));
        } else if (st === "disconnected") {
          setMediaConnState("connecting");
          setStatusText("Đường truyền không ổn định — đang kết nối lại…");
        } else if (st === "failed") {
          if (!iceRestartedRef.current.get(uid)) {
            iceRestartedRef.current.set(uid, true);
            setStatusText("Đang thử thiết lập lại đường truyền media…");
            sendOfferToPeer(uid, pc, { iceRestart: true });
          } else {
            setMediaConnState("failed");
            setCallError(
              hasTurnRef.current
                ? "Không thể kết nối luồng âm thanh/hình ảnh. Vui lòng kiểm tra mạng và thử gọi lại."
                : "Kết nối media bị chặn bởi NAT/Firewall khác mạng (thiếu TURN Server). Hãy thêm METERED_TURN_URL trên Render.",
            );
          }
        }
      };

      peersRef.current.set(uid, pc);
      return pc;
    },
    [conversationId, rebuildRemoteStream, sendOfferToPeer],
  );

  const cleanupMedia = useCallback(() => {
    if (cleanedUpRef.current) return;
    cleanedUpRef.current = true;
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    callRecorderRef.current?.dispose?.();
    callRecorderRef.current = null;
    for (const pc of peersRef.current.values()) {
      try {
        pc.close();
      } catch {
        // ignore
      }
    }
    peersRef.current.clear();
    pendingCandidatesRef.current.clear();
    makingOfferRef.current.clear();
    ignoreOfferRef.current.clear();
    iceRestartedRef.current.clear();
    remoteTracksRef.current.clear();
    audioPipelineRef.current?.dispose?.();
    screenStreamRef.current?.getTracks?.().forEach((t) => t.stop());
    screenStreamRef.current = null;
    rawStreamRef.current?.getTracks?.().forEach((t) => t.stop());
    outboundStreamRef.current?.getTracks?.().forEach((t) => t.stop());
  }, []);

  const syncVideoTrackToPeers = useCallback(
    async (nextVideoTrack) => {
      const outbound = outboundStreamRef.current;
      if (outbound) {
        for (const existing of outbound.getVideoTracks()) {
          if (existing !== nextVideoTrack) outbound.removeTrack(existing);
        }
        if (nextVideoTrack && !outbound.getVideoTracks().includes(nextVideoTrack)) {
          outbound.addTrack(nextVideoTrack);
        }
      }

      for (const [targetId, pc] of peersRef.current.entries()) {
        if (pc.signalingState === "closed") continue;
        try {
          const videoTransceiver = pc
            .getTransceivers()
            .find(
              (tr) =>
                tr.sender?.track?.kind === "video" ||
                tr.receiver?.track?.kind === "video",
            );
          const videoSender =
            videoTransceiver?.sender ||
            pc.getSenders().find((s) => s.track?.kind === "video");

          if (videoSender) {
            if (
              videoTransceiver &&
              nextVideoTrack &&
              videoTransceiver.direction !== "sendrecv"
            ) {
              videoTransceiver.direction = "sendrecv";
              await videoSender.replaceTrack(nextVideoTrack);
              await sendOfferToPeer(targetId, pc);
            } else {
              await videoSender.replaceTrack(nextVideoTrack || null);
            }
          } else if (nextVideoTrack && outbound) {
            pc.addTrack(nextVideoTrack, outbound);
            await sendOfferToPeer(targetId, pc);
          }
        } catch {
          // ignore transient peer track error
        }
      }
    },
    [sendOfferToPeer],
  );

  const stopScreenShare = useCallback(
    async ({ silent = false } = {}) => {
      const activeScreen = screenStreamRef.current;
      if (activeScreen) {
        activeScreen.getTracks().forEach((t) => {
          t.onended = null;
          t.stop();
        });
        screenStreamRef.current = null;
      }
      screenSharingRef.current = false;
      setScreenSharing(false);
      setScreenStream(null);
      setHideSelfPreview(false);

      // Khôi phục lại camera nếu trước đó người dùng đang bật cam
      const camTrack = camOnRef.current
        ? rawStreamRef.current
            ?.getVideoTracks?.()
            .find((t) => t.readyState === "live") || null
        : null;
      if (camTrack) camTrack.enabled = true;

      await syncVideoTrackToPeers(camTrack);
      socket.emit("call.media-state", {
        conversationId,
        screenSharing: false,
      });
      if (!silent) {
        pushToast("Đã dừng chia sẻ màn hình", "info");
      }
    },
    [conversationId, syncVideoTrackToPeers],
  );

  const startScreenShare = useCallback(async () => {
    unlockRemotePlayback();
    setCallError("");
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setCallError(
        "Trình duyệt hiện tại không hỗ trợ chia sẻ màn hình (cần HTTPS trên máy tính).",
      );
      return;
    }
    let displayStream;
    try {
      displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          cursor: "always",
          frameRate: { ideal: 30, max: 60 },
        },
        audio: true,
      });
    } catch (err) {
      if (err?.name === "AbortError" || err?.name === "NotAllowedError") {
        return;
      }
      try {
        displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: { cursor: "always" },
          audio: false,
        });
      } catch {
        setCallError("Không thể bắt đầu chia sẻ màn hình.");
        return;
      }
    }

    const screenTrack = displayStream.getVideoTracks()[0];
    if (!screenTrack) {
      displayStream.getTracks().forEach((t) => t.stop());
      return;
    }

    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
    }

    screenStreamRef.current = displayStream;
    screenSharingRef.current = true;
    setScreenStream(displayStream);
    setScreenSharing(true);
    setHideSelfPreview(false);

    screenTrack.onended = () => {
      stopScreenShare();
    };

    await syncVideoTrackToPeers(screenTrack);
    socket.emit("call.media-state", {
      conversationId,
      screenSharing: true,
    });
    pushToast("Bạn đang chia sẻ màn hình với mọi người", "success");
  }, [conversationId, stopScreenShare, syncVideoTrackToPeers, unlockRemotePlayback]);

  // Theo dõi trạng thái Toàn màn hình cho sân khấu trình chiếu
  useEffect(() => {
    const onFsChange = () => {
      setIsStageFullscreen(
        Boolean(
          document.fullscreenElement &&
            document.fullscreenElement === presentStageRef.current,
        ),
      );
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleStageFullscreen = async () => {
    try {
      if (document.fullscreenElement === presentStageRef.current) {
        await document.exitFullscreen();
      } else if (presentStageRef.current?.requestFullscreen) {
        await presentStageRef.current.requestFullscreen();
      }
    } catch {
      // ignore fullscreen denial
    }
  };

  // Khởi tạo cuộc gọi: Lấy TURN/ICE -> gắn listeners -> khởi chạy audio/recorder -> emit call.start
  useEffect(() => {
    cleanedUpRef.current = false;
    let cancelled = false;
    let rafId = null;
    let fallbackConnectTimer = null;

    const raw = rawStreamRef.current;
    const pipeline = createCallAudioPipeline(raw, initialNoiseSuppression);
    audioPipelineRef.current = pipeline;

    const outbound = new MediaStream();
    if (pipeline.outputTrack) {
      pipeline.outputTrack.enabled = initialMicOn;
      outbound.addTrack(pipeline.outputTrack);
    }
    for (const vTrack of raw?.getVideoTracks?.() || []) {
      vTrack.enabled = initialCamOn;
      outbound.addTrack(vTrack);
    }
    outboundStreamRef.current = outbound;

    if (localVideoRef.current && raw) {
      localVideoRef.current.srcObject = raw;
      localVideoRef.current.play?.().catch(() => {});
    }

    // Khởi tạo bộ ghi âm đa nguồn cho AI (ghi cả giọng mình + tất cả người trong nhóm)
    if (isGroup) {
      const recorder = createCallAudioRecorder();
      callRecorderRef.current = recorder;
      if (recorder.supported) {
        if (raw) recorder.addStream("local", raw);
        const started = recorder.start();
        if (!started) {
          queueMicrotask(() => {
            if (!cancelled) setAiAudioRecording(false);
          });
        }
      }
    }

    const pollLevel = () => {
      setVoiceLevel(pipeline.getLevel());
      rafId = requestAnimationFrame(pollLevel);
    };
    pollLevel();

    const onCallState = (state) => {
      if (String(state?.conversationId) !== conversationId) return;
      const list = state.participants || [];
      setParticipants(list);
      if (list.length > 1) {
        setStatusText((prev) =>
          prev.includes("Đã kết nối") ? prev : "Đang kết nối âm thanh & hình ảnh…",
        );
      }
    };

    const onPeerJoined = async ({ conversationId: cid, participant } = {}) => {
      if (String(cid) !== conversationId || !participant) return;
      const targetId = String(participant.userId);
      if (targetId === myUserId) return;
      setMediaConnState((prev) => (prev === "connected" ? prev : "connecting"));
      const pc = createPeerConnection(targetId);
      await sendOfferToPeer(targetId, pc);
    };

    const onSignal = async ({ conversationId: cid, fromUserId, data } = {}) => {
      if (String(cid) !== conversationId || !fromUserId || !data) return;
      const uid = String(fromUserId);
      if (uid === myUserId) return;
      const pc = createPeerConnection(uid);
      const polite = myUserId < uid;

      try {
        if (data.sdp) {
          const isOffer = data.sdp.type === "offer";
          const offerCollision =
            isOffer &&
            (Boolean(makingOfferRef.current.get(uid)) ||
              pc.signalingState !== "stable");

          const shouldIgnore = !polite && offerCollision;
          ignoreOfferRef.current.set(uid, shouldIgnore);
          if (shouldIgnore) return;

          if (offerCollision && polite) {
            await Promise.all([
              pc.setLocalDescription({ type: "rollback" }),
              pc.setRemoteDescription(new RTCSessionDescription(data.sdp)),
            ]);
          } else {
            await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
          }

          await flushPendingCandidates(uid, pc);

          if (isOffer) {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            socket.emit("call.signal", {
              conversationId,
              targetUserId: uid,
              data: { sdp: pc.localDescription },
            });
          }
        } else if (data.candidate) {
          if (ignoreOfferRef.current.get(uid)) return;
          if (!pc.remoteDescription) {
            const q = pendingCandidatesRef.current.get(uid) || [];
            q.push(data.candidate);
            pendingCandidatesRef.current.set(uid, q);
          } else {
            await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
          }
        }
      } catch {
        // ignore transient SDP/ICE race
      }
    };

    const onPeerLeft = ({ conversationId: cid, userId: leftId } = {}) => {
      if (String(cid) !== conversationId || !leftId) return;
      const uid = String(leftId);
      const pc = peersRef.current.get(uid);
      if (pc) {
        pc.close();
        peersRef.current.delete(uid);
      }
      pendingCandidatesRef.current.delete(uid);
      makingOfferRef.current.delete(uid);
      ignoreOfferRef.current.delete(uid);
      iceRestartedRef.current.delete(uid);
      remoteTracksRef.current.delete(uid);
      callRecorderRef.current?.removeStream?.(uid);
      setRemoteStreams((prev) => {
        const next = { ...prev };
        delete next[uid];
        return next;
      });
    };

    const onRejected = ({ conversationId: cid } = {}) => {
      if (String(cid) !== conversationId) return;
      if (!isGroup) {
        setStatusText("Người nhận đã từ chối cuộc gọi");
      }
    };

    const onTranscript = ({ conversationId: cid, speaker, text, time } = {}) => {
      if (String(cid) !== conversationId || !text) return;
      setTranscriptLines((prev) => [
        ...prev,
        { id: `${Date.now()}-${Math.random()}`, speaker, text, time },
      ]);
    };

    // ĐĂNG KÝ TOÀN BỘ SOCKET LISTENERS TRƯỚC KHI EMIT call.start!
    socket.on("call.state", onCallState);
    socket.on("call.peer-joined", onPeerJoined);
    socket.on("call.signal", onSignal);
    socket.on("call.peer-left", onPeerLeft);
    socket.on("call.rejected", onRejected);
    socket.on("call.transcript", onTranscript);

    const bootstrapCall = async () => {
      // Lấy danh sách ICE/TURN Server từ backend (tối đa 3.5s)
      try {
        const iceRes = await api.get("/calls/ice-servers", {
          timeout: 3500,
          silentLoader: true,
        });
        if (!cancelled && Array.isArray(iceRes?.iceServers) && iceRes.iceServers.length) {
          iceServersRef.current = iceRes.iceServers;
          hasTurnRef.current = Boolean(iceRes.hasTurn);
          setHasTurn(Boolean(iceRes.hasTurn));
        }
      } catch {
        if (!cancelled) {
          iceServersRef.current = FALLBACK_ICE_SERVERS;
          hasTurnRef.current = false;
          setHasTurn(false);
        }
      }

      if (cancelled) return;

      socket.emit(
        "call.start",
        {
          conversationId,
          callType: initialCallType,
          micOn: initialMicOn,
          camOn: initialCamOn,
          noiseSuppression: initialNoiseSuppression,
        },
        (res) => {
          if (cancelled) return;
          if (!res?.ok) {
            setCallError(res?.message || "Không thể kết nối cuộc gọi");
            return;
          }
          const list = res.call?.participants || [];
          setParticipants(list);
          setStatusText(
            list.length > 1
              ? "Đang kết nối âm thanh & hình ảnh…"
              : isGroup
                ? "Đang đổ chuông mời thành viên nhóm…"
                : "Đang đổ chuông…",
          );

          // Phòng trường hợp peer đã ở trong phòng nhưng lỡ mất sự kiện call.peer-joined
          const existingOthers = list.filter(
            (p) => String(p.userId) !== myUserId,
          );
          if (existingOthers.length > 0) {
            fallbackConnectTimer = setTimeout(() => {
              if (cancelled) return;
              for (const peer of existingOthers) {
                const pid = String(peer.userId);
                if (!peersRef.current.has(pid)) {
                  const pc = createPeerConnection(pid);
                  sendOfferToPeer(pid, pc);
                }
              }
            }, 1400);
          }
        },
      );
    };

    bootstrapCall();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (fallbackConnectTimer) clearTimeout(fallbackConnectTimer);
      socket.off("call.state", onCallState);
      socket.off("call.peer-joined", onPeerJoined);
      socket.off("call.signal", onSignal);
      socket.off("call.peer-left", onPeerLeft);
      socket.off("call.rejected", onRejected);
      socket.off("call.transcript", onTranscript);
      socket.emit("call.leave", { conversationId });
      cleanupMedia();
    };
  }, [
    conversationId,
    initialCallType,
    initialMicOn,
    initialCamOn,
    initialNoiseSuppression,
    isGroup,
    myUserId,
    createPeerConnection,
    sendOfferToPeer,
    flushPendingCandidates,
    cleanupMedia,
  ]);

  // Đồng bộ gắn video preview camera khi bật cam, đổi bố cục trình chiếu hoặc phóng to/thu nhỏ
  useEffect(() => {
    if (!minimized && camOn && localVideoRef.current && rawStreamRef.current) {
      localVideoRef.current.srcObject = rawStreamRef.current;
      localVideoRef.current.play?.().catch(() => {});
    }
  }, [camOn, minimized, screenSharing, participants.length]);

  // Web Speech API (vi-VN) ghi phụ đề trực tiếp song song với bộ ghi âm đa nguồn cho AI
  useEffect(() => {
    if (!isGroup || !speechActive || !speechSupported) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
      return;
    }
    const SpeechRec =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return;

    let alive = true;
    const rec = new SpeechRec();
    rec.lang = "vi-VN";
    rec.continuous = true;
    rec.interimResults = false;

    rec.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) {
          const spoken = res[0]?.transcript?.trim();
          if (spoken) {
            const time = new Date().toLocaleTimeString("vi-VN", {
              hour: "2-digit",
              minute: "2-digit",
            });
            setTranscriptLines((prev) => [
              ...prev,
              {
                id: `${Date.now()}-${i}`,
                speaker: user.displayName,
                text: spoken,
                time,
              },
            ]);
            socket.emit("call.transcript", {
              conversationId,
              speaker: user.displayName,
              text: spoken,
              time,
            });
          }
        }
      }
    };

    rec.onend = () => {
      if (alive) {
        try {
          rec.start();
        } catch {
          // ignore restart error
        }
      }
    };

    try {
      rec.start();
      recognitionRef.current = rec;
    } catch {
      // ignore
    }

    return () => {
      alive = false;
      try {
        rec.stop();
      } catch {
        // ignore
      }
    };
  }, [isGroup, speechActive, speechSupported, conversationId, user.displayName]);

  const toggleMic = () => {
    unlockRemotePlayback();
    const next = !micOn;
    setMicOn(next);
    if (audioPipelineRef.current?.outputTrack) {
      audioPipelineRef.current.outputTrack.enabled = next;
    }
    rawStreamRef.current?.getAudioTracks?.().forEach((t) => {
      t.enabled = next;
    });
    socket.emit("call.media-state", { conversationId, micOn: next });
  };

  const toggleNoiseSuppression = async () => {
    unlockRemotePlayback();
    const next = !noiseSuppression;
    setNoiseSuppression(next);
    await audioPipelineRef.current?.setNoiseSuppression?.(next);
    socket.emit("call.media-state", {
      conversationId,
      noiseSuppression: next,
    });
  };

  const toggleCamera = async () => {
    unlockRemotePlayback();
    setCallError("");
    const next = !camOn;
    const raw = rawStreamRef.current;
    let camTrack = raw
      ?.getVideoTracks?.()
      .find((t) => t.readyState === "live");

    if (next && !camTrack) {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            facingMode: "user",
          },
          audio: false,
        });
        camTrack = camStream.getVideoTracks()[0];
        if (camTrack && raw) {
          raw.addTrack(camTrack);
        }
      } catch {
        setCallError("Không thể bật Camera (thiếu quyền hoặc thiết bị).");
        return;
      }
    } else if (camTrack) {
      camTrack.enabled = next;
    }

    camOnRef.current = next;
    setCamOn(next);
    if (!screenSharingRef.current) {
      await syncVideoTrackToPeers(next ? camTrack || null : null);
    }
    socket.emit("call.media-state", { conversationId, camOn: next });
  };

  const toggleAiRecording = () => {
    const rec = callRecorderRef.current;
    if (!rec?.supported) return;
    if (aiAudioRecording) {
      rec.pause();
      setAiAudioRecording(false);
    } else {
      rec.resume();
      setAiAudioRecording(true);
    }
  };

  const addManualNote = (e) => {
    e.preventDefault();
    const trimmed = manualNote.trim();
    if (!trimmed) return;
    const time = new Date().toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    });
    setTranscriptLines((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random()}`,
        speaker: user.displayName,
        text: trimmed,
        time,
      },
    ]);
    socket.emit("call.transcript", {
      conversationId,
      speaker: user.displayName,
      text: trimmed,
      time,
    });
    setManualNote("");
  };

  const uploadAiCallSummary = useCallback(
    async ({ audioBlob, durationSeconds, participantNames, lines }) => {
      if (audioBlob && audioBlob.size > 1024) {
        const form = new FormData();
        const ext = audioBlob.type.includes("ogg")
          ? "ogg"
          : audioBlob.type.includes("mp4")
            ? "m4a"
            : "webm";
        form.append("audio", audioBlob, `call-recording.${ext}`);
        form.append("durationSeconds", String(durationSeconds));
        form.append("participants", JSON.stringify(participantNames));
        form.append("transcriptLines", JSON.stringify(lines));
        return api.post(`/groups/${conversationId}/ai/call-summary`, form, {
          timeout: 90000,
          silentLoader: true,
        });
      }
      return api.post(
        `/groups/${conversationId}/ai/call-summary`,
        {
          durationSeconds,
          participants: participantNames,
          transcriptLines: lines,
        },
        { timeout: 60000, silentLoader: true },
      );
    },
    [conversationId],
  );

  const runAiCallSummary = async () => {
    if (!isGroup || summarizing) return;
    setSummarizing(true);
    setCallError("");
    setSummaryDone("");
    try {
      const audioBlob = callRecorderRef.current
        ? await callRecorderRef.current.flushBlob({
            restartAfter: aiAudioRecording,
          })
        : null;
      const names = participantsRef.current.length
        ? participantsRef.current.map((p) => p.displayName)
        : [user.displayName];
      const lines = transcriptLinesRef.current.map(({ speaker, text, time }) => ({
        speaker,
        text,
        time,
      }));
      const res = await uploadAiCallSummary({
        audioBlob,
        durationSeconds: secondsRef.current,
        participantNames: names,
        lines,
      });
      hasSummarizedLatestRef.current = true;
      setSummaryDone(
        res?.usedAudio
          ? "AI đã nghe lại bản ghi âm, tóm tắt chi tiết và gửi vào nhóm!"
          : "AI đã tạo biên bản chi tiết và gửi vào khung chat nhóm!",
      );
      onSummaryPosted?.(res, conversationId);
    } catch (err) {
      setCallError(err.message || "Không thể tóm tắt cuộc gọi");
    } finally {
      setSummarizing(false);
    }
  };

  const handleEndCall = async () => {
    // Nếu là cuộc gọi nhóm & bật Tự động gửi biên bản AI khi kết thúc
    const shouldAutoSummarize =
      isGroup &&
      autoSummarizeOnEnd &&
      !hasSummarizedLatestRef.current &&
      !summarizing &&
      (secondsRef.current >= 3 || transcriptLinesRef.current.length > 0);

    let finalAudioBlob = null;
    const finalDuration = secondsRef.current;
    const finalNames = participantsRef.current.length
      ? participantsRef.current.map((p) => p.displayName)
      : [user.displayName];
    const finalLines = transcriptLinesRef.current.map(
      ({ speaker, text, time }) => ({ speaker, text, time }),
    );

    if (shouldAutoSummarize && callRecorderRef.current) {
      try {
        finalAudioBlob = await callRecorderRef.current.flushBlob({
          restartAfter: false,
        });
      } catch {
        finalAudioBlob = null;
      }
    }

    socket.emit("call.leave", { conversationId });
    cleanupMedia();
    onEnded?.();

    if (shouldAutoSummarize && (finalAudioBlob || finalLines.length > 0)) {
      pushToast(
        "AI đang phân tích bản ghi âm & tóm tắt chi tiết cuộc gọi để gửi vào nhóm…",
        "info",
        5000,
      );
      uploadAiCallSummary({
        audioBlob: finalAudioBlob,
        durationSeconds: finalDuration,
        participantNames: finalNames,
        lines: finalLines,
      })
        .then((res) => {
          onSummaryPosted?.(res, conversationId);
        })
        .catch(() => {
          pushToast("Không thể tự động tạo biên bản AI cuộc gọi", "error");
        });
    }
  };

  const formatTimer = (sec) => {
    const m = String(Math.floor(sec / 60)).padStart(2, "0");
    const s = String(sec % 60).padStart(2, "0");
    return `${m}:${s}`;
  };

  const remotePeers = participants.filter(
    (p) => String(p.userId) !== myUserId,
  );
  const remotePresenter = [...remotePeers]
    .filter((p) => p.screenSharing)
    .sort((a, b) => (b.screenSharingAt || 0) - (a.screenSharingAt || 0))[0];
  const activePresenter = screenSharing
    ? {
        isSelf: true,
        userId: myUserId,
        displayName: user.displayName,
        stream: screenStream,
      }
    : remotePresenter
      ? {
          isSelf: false,
          userId: String(remotePresenter.userId),
          displayName: remotePresenter.displayName,
          stream: remoteStreams[String(remotePresenter.userId)] || null,
        }
      : null;

  const myTone = getAvatarTone(user._id || user.displayName);

  const renderSelfTile = (compact = false) => (
    <div
      className={`zcall-tile is-self ${camOn ? "has-video" : ""} ${
        micOn && voiceLevel > 14 ? "is-speaking" : ""
      } ${compact ? "is-compact" : ""} ${screenSharing ? "is-presenter-tile" : ""}`}
    >
      {camOn ? (
        <video
          ref={localVideoRef}
          autoPlay
          playsInline
          muted
          className="zcall-tile-video is-mirrored"
        />
      ) : (
        <div className="zcall-tile-avatar-wrap">
          <span
            className="zcall-tile-avatar"
            style={{
              background: myTone.bg,
              color: myTone.fg,
              boxShadow:
                micOn && voiceLevel > 14
                  ? `0 0 0 ${Math.min(14, 4 + voiceLevel / 8)}px rgba(52, 211, 153, 0.42)`
                  : undefined,
            }}
          >
            {getInitials(user.displayName)}
            {user.avatarKey && (
              <ProtectedImage
                path={`/users/${user._id}/avatar?v=${user.avatarKey}`}
                token={token}
                alt={user.displayName}
              />
            )}
          </span>
        </div>
      )}
      <div className="zcall-tile-footer">
        <span className="zcall-tile-name">{user.displayName} (Bạn)</span>
        <span className="zcall-tile-badges">
          {screenSharing && (
            <span title="Bạn đang chia sẻ màn hình">
              <MonitorUp size={12} />
            </span>
          )}
          {noiseSuppression && <AudioLines size={12} />}
          {micOn ? <Mic size={13} /> : <MicOff size={13} className="is-off" />}
        </span>
      </div>
    </div>
  );

  // Luôn giữ RemoteAudioSink sống ở root (kể cả lúc thu nhỏ hoặc đổi chế độ trình chiếu)
  const audioSinks = Object.entries(remoteStreams).map(([uid, stream]) => (
    <RemoteAudioSink
      key={uid}
      stream={stream}
      onAutoplayBlocked={() => setAudioBlocked(true)}
    />
  ));

  if (minimized) {
    return (
      <>
        {audioSinks}
        <div
          className="zcall-mini-pill"
          role="region"
          aria-label="Cuộc gọi đang diễn ra"
        >
          <span className="zcall-mini-dot" />
          <div className="zcall-mini-info">
            <b>{conversation.name}</b>
            <small>
              {formatTimer(seconds)} ·{" "}
              {screenSharing
                ? "Đang chia sẻ màn hình"
                : isGroup && aiAudioRecording
                  ? "AI đang ghi nhận"
                  : noiseSuppression
                    ? "Khử ồn Bật"
                    : "Khử ồn Tắt"}
            </small>
          </div>
          <button
            type="button"
            className={`zcall-mini-btn ${!micOn ? "is-off" : ""}`}
            title={micOn ? "Tắt Micro" : "Bật Micro"}
            onClick={toggleMic}
          >
            {micOn ? <Mic size={15} /> : <MicOff size={15} />}
          </button>
          <button
            type="button"
            className="zcall-mini-btn"
            title="Mở rộng màn hình cuộc gọi"
            onClick={() => setMinimized(false)}
          >
            <Maximize2 size={15} />
          </button>
          <button
            type="button"
            className="zcall-mini-btn is-end"
            title="Kết thúc cuộc gọi"
            onClick={handleEndCall}
          >
            <PhoneOff size={15} />
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      {audioSinks}
      <div
        className="zcall-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="Màn hình cuộc gọi"
      >
        <div
          className={`zcall-shell ${isGroup && aiNotesOpen ? "has-ai-side" : ""} ${
            activePresenter ? "is-presenting" : ""
          }`}
        >
          <div className="zcall-stage-col">
            {/* Header cuộc gọi */}
            <header className="zcall-topbar">
              <div className="zcall-topbar-left">
                <span className="zcall-live-badge">
                  <i />
                  {formatTimer(seconds)}
                </span>
                <div>
                  <h2>{conversation.name}</h2>
                  <small>
                    {statusText}
                    {isGroup
                      ? ` · ${Math.max(1, participants.length)} người trong phòng`
                      : ""}
                  </small>
                </div>
              </div>
              <div className="zcall-topbar-right">
                {remotePeers.length > 0 && (
                  <span
                    className={`zcall-conn-badge is-${mediaConnState}`}
                    title={
                      hasTurn
                        ? "Đã bật TURN Relay xuyên mạng NAT/Firewall"
                        : "Chưa cấu hình TURN Server (chỉ dùng STUN)"
                    }
                  >
                    {mediaConnState === "failed" ? (
                      <AlertTriangle size={12} />
                    ) : (
                      <Wifi size={12} />
                    )}
                    {mediaConnState === "connected"
                      ? "Media ổn định"
                      : mediaConnState === "failed"
                        ? "Lỗi kết nối media"
                        : "Đang bắt tay media…"}
                  </span>
                )}
                {isGroup && aiAudioRecording && (
                  <span className="zcall-ai-rec-pill" title="AI đang ghi nhận âm thanh cuộc gọi để tóm tắt chi tiết">
                    <i />
                    AI đang ghi âm
                  </span>
                )}
                {noiseSuppression && (
                  <span className="zcall-ns-badge">
                    <AudioLines size={13} />
                    Khử ồn
                  </span>
                )}
                <button
                  type="button"
                  className="zcall-top-btn"
                  title="Thu nhỏ cuộc gọi"
                  onClick={() => setMinimized(true)}
                >
                  <Minimize2 size={17} />
                </button>
              </div>
            </header>

            {audioBlocked && (
              <div className="zcall-audio-unlock-bar">
                <span>
                  <Volume2 size={15} />
                  Trình duyệt đang tạm chặn phát âm thanh cuộc gọi.
                </span>
                <button
                  type="button"
                  className="zcall-present-pill-btn"
                  onClick={unlockRemotePlayback}
                >
                  Bấm để bật loa ngay
                </button>
              </div>
            )}

            {callError && <div className="zcall-error-strip">{callError}</div>}

            {/* Thanh thông báo đang trình chiếu kiểu Google Meet */}
            {activePresenter && (
              <div className="zcall-present-bar">
                <div className="zcall-present-bar-left">
                  <span className="zcall-present-dot" />
                  <MonitorUp size={15} />
                  <span>
                    {activePresenter.isSelf
                      ? "Bạn đang chia sẻ màn hình với mọi người"
                      : `${activePresenter.displayName} đang trình bày màn hình`}
                  </span>
                </div>
                <div className="zcall-present-bar-actions">
                  {activePresenter.isSelf ? (
                    <>
                      <button
                        type="button"
                        className="zcall-present-pill-btn"
                        onClick={() => setHideSelfPreview((v) => !v)}
                      >
                        {hideSelfPreview ? <Eye size={13} /> : <EyeOff size={13} />}
                        <span>
                          {hideSelfPreview ? "Hiện xem trước" : "Ẩn xem trước"}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="zcall-present-pill-btn"
                        onClick={startScreenShare}
                      >
                        <RefreshCw size={13} />
                        <span>Đổi cửa sổ</span>
                      </button>
                      <button
                        type="button"
                        className="zcall-present-stop-btn"
                        onClick={() => stopScreenShare()}
                      >
                        <MonitorOff size={13} />
                        <span>Dừng chia sẻ</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="zcall-present-pill-btn"
                      onClick={toggleStageFullscreen}
                    >
                      {isStageFullscreen ? (
                        <Minimize2 size={13} />
                      ) : (
                        <Maximize2 size={13} />
                      )}
                      <span>
                        {isStageFullscreen
                          ? "Thoát toàn màn hình"
                          : "Toàn màn hình"}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Chế độ Trình chiếu Google Meet */}
            {activePresenter ? (
              <div className="zcall-present-layout">
                <div className="zcall-present-stage" ref={presentStageRef}>
                  {activePresenter.isSelf && hideSelfPreview ? (
                    <div className="zcall-present-hidden-card">
                      <span className="zcall-present-hidden-icon">
                        <MonitorUp size={28} />
                      </span>
                      <strong>Bạn đang chia sẻ màn hình</strong>
                      <p>
                        Bản xem trước đã được ẩn để tránh hiệu ứng lặp vô tận khi
                        chia sẻ cùng cửa sổ trình duyệt.
                      </p>
                      <div className="zcall-present-hidden-actions">
                        <button
                          type="button"
                          className="zcall-present-pill-btn"
                          onClick={() => setHideSelfPreview(false)}
                        >
                          <Eye size={14} />
                          Hiện lại bản xem trước
                        </button>
                        <button
                          type="button"
                          className="zcall-present-stop-btn"
                          onClick={() => stopScreenShare()}
                        >
                          <MonitorOff size={14} />
                          Dừng chia sẻ
                        </button>
                      </div>
                    </div>
                  ) : activePresenter.stream &&
                    activePresenter.stream
                      .getVideoTracks?.()
                      .some((t) => t.readyState === "live") ? (
                    <>
                      <ScreenStageVideo stream={activePresenter.stream} />
                      <div className="zcall-present-stage-footer">
                        <span className="zcall-present-label">
                          <MonitorUp size={13} />
                          {activePresenter.isSelf
                            ? "Màn hình của bạn"
                            : `Màn hình của ${activePresenter.displayName}`}
                        </span>
                        <button
                          type="button"
                          className="zcall-stage-fs-btn"
                          title={
                            isStageFullscreen
                              ? "Thoát toàn màn hình"
                              : "Xem toàn màn hình"
                          }
                          onClick={toggleStageFullscreen}
                        >
                          {isStageFullscreen ? (
                            <Minimize2 size={15} />
                          ) : (
                            <Maximize2 size={15} />
                          )}
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="zcall-present-hidden-card">
                      <LoaderCircle size={26} className="spin" />
                      <strong>Đang tải hình ảnh chia sẻ màn hình…</strong>
                      {!hasTurn && (
                        <p>
                          Nếu chờ quá lâu khi gọi khác mạng, hãy cấu hình TURN
                          Server trên Render.
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="zcall-filmstrip">
                  {renderSelfTile(true)}
                  {remotePeers.map((p) => (
                    <RemoteTile
                      key={p.userId}
                      participant={p}
                      stream={remoteStreams[String(p.userId)]}
                      token={token}
                      isPresenting={String(p.userId) === activePresenter.userId}
                      compact={true}
                    />
                  ))}
                </div>
              </div>
            ) : (
              <div
                className={`zcall-grid count-${Math.min(4, Math.max(1, remotePeers.length + 1))}`}
              >
                {renderSelfTile(false)}

                {remotePeers.length === 0 && (
                  <div className="zcall-tile is-waiting">
                    <div className="zcall-tile-avatar-wrap">
                      <span className="zcall-tile-avatar zcall-ring-pulse">
                        {isGroup ? (
                          <UsersRound size={34} />
                        ) : (
                          getInitials(conversation.name)
                        )}
                      </span>
                    </div>
                    <p className="zcall-waiting-text">
                      {isGroup
                        ? "Đang chờ các thành viên nhóm tham gia…"
                        : `Đang gọi cho ${conversation.name}…`}
                    </p>
                  </div>
                )}

                {remotePeers.map((p) => (
                  <RemoteTile
                    key={p.userId}
                    participant={p}
                    stream={remoteStreams[String(p.userId)]}
                    token={token}
                  />
                ))}
              </div>
            )}

            {/* Thanh điều khiển đáy */}
            <div className="zcall-controls">
              <button
                type="button"
                className={`zcall-ctrl-btn ${!micOn ? "is-muted" : ""}`}
                onClick={toggleMic}
              >
                <span>{micOn ? <Mic size={22} /> : <MicOff size={22} />}</span>
                <small>{micOn ? "Tắt mic" : "Bật mic"}</small>
              </button>

              <button
                type="button"
                className={`zcall-ctrl-btn ${!camOn ? "is-muted" : "is-on-blue"}`}
                onClick={toggleCamera}
              >
                <span>
                  {camOn ? <Video size={22} /> : <VideoOff size={22} />}
                </span>
                <small>{camOn ? "Tắt cam" : "Bật cam"}</small>
              </button>

              <button
                type="button"
                className={`zcall-ctrl-btn ${screenSharing ? "is-on-present" : ""}`}
                onClick={() =>
                  screenSharing ? stopScreenShare() : startScreenShare()
                }
              >
                <span>
                  {screenSharing ? (
                    <MonitorOff size={22} />
                  ) : (
                    <MonitorUp size={22} />
                  )}
                </span>
                <small>
                  {screenSharing ? "Dừng chia sẻ" : "Chia sẻ màn hình"}
                </small>
              </button>

              <button
                type="button"
                className={`zcall-ctrl-btn ${noiseSuppression ? "is-on-teal" : ""}`}
                onClick={toggleNoiseSuppression}
              >
                <span>
                  <AudioLines size={22} />
                </span>
                <small>
                  {noiseSuppression ? "Khử ồn: Bật" : "Khử ồn: Tắt"}
                </small>
              </button>

              {isGroup && (
                <button
                  type="button"
                  className={`zcall-ctrl-btn ${aiNotesOpen ? "is-on-ai" : ""}`}
                  onClick={() => setAiNotesOpen((v) => !v)}
                >
                  <span>
                    <Sparkles size={22} />
                  </span>
                  <small>AI Thư ký</small>
                </button>
              )}

              <button
                type="button"
                className="zcall-ctrl-btn is-end"
                onClick={handleEndCall}
              >
                <span>
                  <PhoneOff size={22} />
                </span>
                <small>Kết thúc</small>
              </button>
            </div>
          </div>

          {/* Panel AI Thư ký: Ghi âm toàn bộ cuộc họp + Phụ đề trực tiếp + Tóm tắt chi tiết gửi nhóm */}
          {isGroup && aiNotesOpen && (
            <aside className="zcall-ai-side">
              <div className="zcall-ai-head">
                <div>
                  <h3>
                    <Sparkles size={16} />
                    AI Thư ký cuộc gọi nhóm
                  </h3>
                  <small>
                    Tự động ghi âm cuộc hội thoại &amp; lập biên bản chi tiết gửi
                    vào nhóm
                  </small>
                </div>
              </div>

              <div className="zcall-ai-rec-bar">
                <button
                  type="button"
                  className={`zcall-speech-btn ${aiAudioRecording ? "is-recording" : ""}`}
                  onClick={toggleAiRecording}
                >
                  <Radio size={14} />
                  {aiAudioRecording
                    ? "AI đang ghi âm toàn bộ cuộc gọi…"
                    : "Bật AI ghi âm cuộc gọi"}
                </button>

                {speechSupported && (
                  <button
                    type="button"
                    className={`zcall-caption-toggle ${speechActive ? "is-on" : ""}`}
                    onClick={() => setSpeechActive((v) => !v)}
                  >
                    <span>
                      {speechActive
                        ? "Phụ đề tiếng Việt trực tiếp: Đang bật"
                        : "Bật phụ đề tiếng Việt trực tiếp"}
                    </span>
                  </button>
                )}

                <label className="zcall-auto-summary-row">
                  <input
                    type="checkbox"
                    checked={autoSummarizeOnEnd}
                    onChange={(e) => setAutoSummarizeOnEnd(e.target.checked)}
                  />
                  <span>Tự động tóm tắt chi tiết &amp; gửi vào nhóm khi kết thúc</span>
                </label>
              </div>

              <div className="zcall-transcript-list">
                {transcriptLines.length === 0 ? (
                  <div className="zcall-transcript-empty">
                    <Sparkles size={22} />
                    <p>
                      {aiAudioRecording
                        ? "AI đang tự động ghi nhận giọng nói của tất cả thành viên. Bạn có thể ghi chú thêm ý quan trọng bên dưới hoặc bấm lập biên bản bất cứ lúc nào."
                        : "Bật AI ghi âm cuộc gọi hoặc thêm ghi chú bên dưới để AI tóm tắt chi tiết và gửi vào nhóm."}
                    </p>
                  </div>
                ) : (
                  transcriptLines.map((line) => (
                    <div key={line.id} className="zcall-transcript-item">
                      <div className="zcall-transcript-meta">
                        <b>{line.speaker}</b>
                        <time>{line.time}</time>
                      </div>
                      <p>{line.text}</p>
                    </div>
                  ))
                )}
              </div>

              <form className="zcall-note-form" onSubmit={addManualNote}>
                <input
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder="Ghi chú thêm ý chính trong cuộc họp…"
                  maxLength={400}
                />
                <button
                  type="submit"
                  disabled={!manualNote.trim()}
                  aria-label="Thêm ghi chú"
                >
                  <Send size={14} />
                </button>
              </form>

              {summaryDone && (
                <div className="zcall-summary-ok">
                  <CheckCircle2 size={14} />
                  <span>{summaryDone}</span>
                </div>
              )}

              <button
                type="button"
                className="primary zcall-summarize-btn"
                disabled={summarizing}
                onClick={runAiCallSummary}
              >
                {summarizing ? (
                  <>
                    <LoaderCircle size={15} className="spin" />
                    AI đang nghe &amp; lập biên bản chi tiết…
                  </>
                ) : (
                  <>
                    <Sparkles size={15} />
                    Tóm tắt chi tiết &amp; gửi vào nhóm
                  </>
                )}
              </button>
            </aside>
          )}
        </div>
      </div>
    </>
  );
}
