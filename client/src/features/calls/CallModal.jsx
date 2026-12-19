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
  X,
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

function serializeSdp(desc) {
  if (!desc) return null;
  return { type: desc.type, sdp: desc.sdp };
}

function serializeCandidate(cand) {
  if (!cand) return null;
  if (typeof cand.toJSON === "function") return cand.toJSON();
  return {
    candidate: cand.candidate,
    sdpMid: cand.sdpMid,
    sdpMLineIndex: cand.sdpMLineIndex,
    usernameFragment: cand.usernameFragment,
  };
}

// Phát âm thanh người gọi từ xa độc lập với bố cục tile/thu nhỏ/trình chiếu
function RemoteAudioSink({ stream, onAutoplayBlocked }) {
  const audioRef = useRef(null);
  const audioTracks =
    stream?.getAudioTracks?.().filter((t) => t.readyState === "live") || [];
  const trackSig = audioTracks.map((t) => `${t.id}:${t.muted}`).join(",");

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    if (!audioTracks.length) {
      el.srcObject = null;
      return;
    }
    // Tách riêng MediaStream chỉ gồm audio để track video muted không làm chậm bộ giải mã loa
    const audioOnly = new MediaStream(audioTracks);
    el.srcObject = audioOnly;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        onAutoplayBlocked?.();
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stream, trackSig, onAutoplayBlocked]);

  return (
    <audio
      ref={audioRef}
      autoPlay
      playsInline
      data-call-remote-audio="true"
      onLoadedMetadata={(e) => e.currentTarget.play().catch(() => onAutoplayBlocked?.())}
      onCanPlay={(e) => e.currentTarget.play().catch(() => {})}
      style={{
        position: "fixed",
        width: 1,
        height: 1,
        opacity: 0,
        pointerEvents: "none",
      }}
    />
  );
}

// Khung phát màn hình chia sẻ kiểu Google Meet (luôn muted vì âm thanh đã phát qua RemoteAudioSink)
function ScreenStageVideo({ stream }) {
  const videoRef = useRef(null);
  const videoSig = (stream?.getVideoTracks?.() || [])
    .map((t) => `${t.id}:${t.readyState}:${t.muted}`)
    .join(",");

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = stream || null;
    if (stream) {
      el.play().catch(() => {});
    }
  }, [stream, videoSig]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted
      data-call-remote-video="true"
      onLoadedMetadata={(e) => e.currentTarget.play().catch(() => {})}
      onCanPlay={(e) => e.currentTarget.play().catch(() => {})}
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
  const videoTracks = stream?.getVideoTracks?.() || [];
  const hasLiveVideoTrack = videoTracks.some((t) => t.readyState === "live");
  const hasUnmutedVideo = videoTracks.some(
    (t) => t.readyState === "live" && !t.muted,
  );
  const hasVideo = Boolean(
    !isPresenting && ((participant.camOn && hasLiveVideoTrack) || hasUnmutedVideo),
  );

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = stream || null;
    if (stream && hasLiveVideoTrack) {
      el.play().catch(() => {});
    }
  }, [stream, hasLiveVideoTrack, hasVideo]);

  return (
    <div
      className={`zcall-tile ${hasVideo ? "has-video" : ""} ${compact ? "is-compact" : ""} ${
        isPresenting ? "is-presenter-tile" : ""
      }`}
    >
      {/* Giữ thẻ video luôn mount sẵn để giải mã khung hình ngay lập tức khi track unmute */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        data-call-remote-video="true"
        onLoadedMetadata={(e) => e.currentTarget.play().catch(() => {})}
        onCanPlay={(e) => e.currentTarget.play().catch(() => {})}
        className={`zcall-tile-video ${hasVideo ? "" : "is-hidden"}`}
      />
      {!hasVideo && (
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
  const [iceServerCount, setIceServerCount] = useState(FALLBACK_ICE_SERVERS.length);
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagRows, setDiagRows] = useState([]);
  const [audioBlocked, setAudioBlocked] = useState(false);

  // AI Ghi âm cuộc hội thoại & Tóm tắt chi tiết gửi vào nhóm
  const [aiNotesOpen, setAiNotesOpen] = useState(() =>
    Boolean(isGroup && (typeof window === "undefined" || window.innerWidth > 768)),
  );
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
  const iceReadyRef = useRef(Promise.resolve());
  const audioPipelineRef = useRef(null);
  const callRecorderRef = useRef(null);
  const localVideoRef = useRef(null);
  const presentStageRef = useRef(null);

  // Per-peer WebRTC state maps (Perfect Negotiation + ICE Queue + Disconnect Recovery)
  const peersRef = useRef(new Map());
  const pendingCandidatesRef = useRef(new Map());
  const makingOfferRef = useRef(new Map());
  const ignoreOfferRef = useRef(new Map());
  const iceRestartedRef = useRef(new Map());
  const disconnectTimersRef = useRef(new Map());

  const recognitionRef = useRef(null);
  const secondsRef = useRef(0);
  const participantsRef = useRef([]);
  const transcriptLinesRef = useRef([]);
  const hasSummarizedLatestRef = useRef(false);
  const mountedRef = useRef(false);
  const joinedCallRef = useRef(false);
  const rawStopTimerRef = useRef(null);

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
    const pc = peersRef.current.get(uid);
    if (!pc || pc.signalingState === "closed") return;
    const pickBest = (kind) => {
      const live = pc
        .getReceivers()
        .map((r) => r.track)
        .filter((t) => t && t.kind === kind && t.readyState === "live");
      if (!live.length) return null;
      // Ưu tiên track chưa bị muted để tránh track cũ chặn khung hình <video>/<audio>
      return live.find((t) => !t.muted) || live[live.length - 1];
    };
    const bestAudio = pickBest("audio");
    const bestVideo = pickBest("video");
    const selected = [bestAudio, bestVideo].filter(Boolean);
    const fresh = new MediaStream(selected);
    setRemoteStreams((prev) => ({ ...prev, [uid]: fresh }));
    if (bestAudio) {
      callRecorderRef.current?.addStream?.(uid, new MediaStream([bestAudio]));
    }
  }, []);

  const getActiveLocalTracks = useCallback(() => {
    const outbound = outboundStreamRef.current;
    const audioTrack =
      outbound?.getAudioTracks?.().find((t) => t.readyState === "live") ||
      rawStreamRef.current?.getAudioTracks?.().find((t) => t.readyState === "live") ||
      null;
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
    return {
      outbound,
      audioTrack,
      videoTrack: activeScreenTrack || activeCamTrack || null,
    };
  }, []);

  // Chuẩn W3C Unified Plan:
  // - Offerer (createMissingTransceivers=true): tạo đủ 2 transceiver audio + video (sendrecv) trước createOffer()
  // - Answerer (createMissingTransceivers=false): gắn track trực tiếp lên transceiver đã khớp m-line SAU setRemoteDescription(offer)
  const attachLocalTracksToPeer = useCallback(
    async (pc, { createMissingTransceivers = false } = {}) => {
      if (!pc || pc.signalingState === "closed") return;
      const { outbound, audioTrack, videoTrack } = getActiveLocalTracks();

      const bindKind = async (kind, track) => {
        const transceivers = pc.getTransceivers();
        const isKind = (tr) =>
          tr.receiver?.track?.kind === kind || tr.sender?.track?.kind === kind;
        // Ưu tiên transceiver đã được gắn mid từ SDP Offer để tránh transceiver mồ côi
        const matched =
          transceivers.find((tr) => tr.mid != null && isKind(tr)) ||
          transceivers.find((tr) => isKind(tr));

        if (matched) {
          if (matched.direction !== "sendrecv") {
            matched.direction = "sendrecv";
          }
          if (outbound && typeof matched.sender?.setStreams === "function") {
            try {
              matched.sender.setStreams(outbound);
            } catch {
              // ignore on browsers without setStreams
            }
          }
          if (matched.sender && matched.sender.track !== track) {
            await matched.sender.replaceTrack(track || null);
          }
        } else if (createMissingTransceivers) {
          if (track && outbound) {
            pc.addTrack(track, outbound);
          } else {
            pc.addTransceiver(kind, { direction: "sendrecv" });
          }
        }
      };

      await bindKind("audio", audioTrack);
      await bindKind("video", videoTrack);
    },
    [getActiveLocalTracks],
  );

  const sendOfferToPeer = useCallback(
    async (uid, pc, { iceRestart = false } = {}) => {
      if (!pc || pc.signalingState === "closed") return;
      try {
        makingOfferRef.current.set(uid, true);
        const offer = await pc.createOffer(
          iceRestart ? { iceRestart: true } : undefined,
        );
        if (pc.signalingState !== "stable" && !iceRestart) return;
        await pc.setLocalDescription(offer);
        socket.emit("call.signal", {
          conversationId,
          targetUserId: uid,
          data: { sdp: serializeSdp(pc.localDescription) },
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

  // Khởi tạo RTCPeerConnection sạch chuẩn W3C Unified Plan (chưa gắn transceiver trước khi xác định Offerer/Answerer)
  const createPeerConnection = useCallback(
    (targetUserId) => {
      const uid = String(targetUserId);
      const existing = peersRef.current.get(uid);
      if (existing && existing.signalingState !== "closed") return existing;

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 4,
      });

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          socket.emit("call.signal", {
            conversationId,
            targetUserId: uid,
            data: { candidate: serializeCandidate(e.candidate) },
          });
        }
      };

      pc.ontrack = (e) => {
        const track = e.track;
        if (track) {
          track.onmute = () => rebuildRemoteStream(uid);
          track.onunmute = () => rebuildRemoteStream(uid);
          track.onended = () => rebuildRemoteStream(uid);
        }
        rebuildRemoteStream(uid);
      };

      const clearDisconnectTimer = () => {
        const timer = disconnectTimersRef.current.get(uid);
        if (timer) {
          clearTimeout(timer);
          disconnectTimersRef.current.delete(uid);
        }
      };

      const handleConnStateChange = () => {
        const iceSt = pc.iceConnectionState;
        const connSt = pc.connectionState;
        if (
          iceSt === "connected" ||
          iceSt === "completed" ||
          connSt === "connected"
        ) {
          clearDisconnectTimer();
          iceRestartedRef.current.set(uid, false);
          setMediaConnState("connected");
          setStatusText("Đã kết nối âm thanh & hình ảnh");
          setCallError("");
          rebuildRemoteStream(uid);
        } else if (iceSt === "failed" || connSt === "failed") {
          clearDisconnectTimer();
          if (!iceRestartedRef.current.get(uid)) {
            iceRestartedRef.current.set(uid, true);
            setMediaConnState("connecting");
            setStatusText("Đang thiết lập lại đường truyền media qua TURN…");
            sendOfferToPeer(uid, pc, { iceRestart: true });
          } else {
            setMediaConnState("failed");
            setCallError(
              hasTurnRef.current
                ? "Không thể kết nối luồng âm thanh/hình ảnh. Hãy bấm vào biểu tượng sóng mạng phía trên → Kết nối lại media."
                : "Kết nối media bị chặn bởi NAT/Firewall khác mạng (thiếu TURN Server). Hãy kiểm tra METERED_TURN_URL trên Render.",
            );
          }
        } else if (iceSt === "disconnected" || connSt === "disconnected") {
          setMediaConnState("connecting");
          setStatusText("Đường truyền không ổn định — đang kết nối lại…");
          if (!disconnectTimersRef.current.has(uid)) {
            disconnectTimersRef.current.set(
              uid,
              setTimeout(() => {
                disconnectTimersRef.current.delete(uid);
                if (
                  pc.signalingState !== "closed" &&
                  (pc.iceConnectionState === "disconnected" ||
                    pc.connectionState === "disconnected")
                ) {
                  sendOfferToPeer(uid, pc, { iceRestart: true });
                }
              }, 4000),
            );
          }
        } else if (iceSt === "checking" || iceSt === "new") {
          setMediaConnState((prev) =>
            prev === "connected" ? prev : "connecting",
          );
        }
      };

      pc.oniceconnectionstatechange = handleConnStateChange;
      pc.onconnectionstatechange = handleConnStateChange;

      peersRef.current.set(uid, pc);
      return pc;
    },
    [conversationId, rebuildRemoteStream, sendOfferToPeer],
  );

  const cleanupMedia = useCallback(({ stopRawTracks = true } = {}) => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    callRecorderRef.current?.dispose?.();
    callRecorderRef.current = null;
    for (const timer of disconnectTimersRef.current.values()) {
      clearTimeout(timer);
    }
    disconnectTimersRef.current.clear();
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
    audioPipelineRef.current?.dispose?.();
    audioPipelineRef.current = null;
    if (stopRawTracks) {
      if (rawStopTimerRef.current) {
        clearTimeout(rawStopTimerRef.current);
        rawStopTimerRef.current = null;
      }
      screenStreamRef.current?.getTracks?.().forEach((t) => t.stop());
      screenStreamRef.current = null;
      rawStreamRef.current?.getTracks?.().forEach((t) => t.stop());
      outboundStreamRef.current = null;
    }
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
          const transceivers = pc.getTransceivers();
          const isVideo = (tr) =>
            tr.receiver?.track?.kind === "video" ||
            tr.sender?.track?.kind === "video";
          const videoTransceiver =
            transceivers.find((tr) => tr.mid != null && isVideo(tr)) ||
            transceivers.find((tr) => isVideo(tr));
          const videoSender =
            videoTransceiver?.sender ||
            pc.getSenders().find((s) => s.track?.kind === "video");

          if (videoSender) {
            const needsNegotiation = Boolean(
              videoTransceiver &&
                nextVideoTrack &&
                videoTransceiver.direction !== "sendrecv" &&
                videoTransceiver.direction !== "sendonly",
            );
            if (needsNegotiation) {
              videoTransceiver.direction = "sendrecv";
            }
            if (outbound && typeof videoSender.setStreams === "function") {
              try {
                videoSender.setStreams(outbound);
              } catch {
                // ignore
              }
            }
            await videoSender.replaceTrack(nextVideoTrack || null);
            if (needsNegotiation) {
              await sendOfferToPeer(targetId, pc);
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

  const forceReconnectMedia = useCallback(async () => {
    unlockRemotePlayback();
    setCallError("");
    setMediaConnState("connecting");
    setStatusText("Đang thiết lập lại đường truyền âm thanh & hình ảnh…");
    const targetIds = new Set(peersRef.current.keys());
    for (const p of participantsRef.current) {
      const pid = String(p.userId);
      if (pid !== myUserId) targetIds.add(pid);
    }
    if (!targetIds.size) {
      pushToast("Chưa có người nhận trong phòng gọi", "info");
      return;
    }
    for (const uid of targetIds) {
      const pc = createPeerConnection(uid);
      iceRestartedRef.current.set(uid, false);
      await attachLocalTracksToPeer(pc, { createMissingTransceivers: true });
      await sendOfferToPeer(uid, pc, { iceRestart: true });
    }
    pushToast("Đã gửi yêu cầu kết nối lại âm thanh & camera", "info");
  }, [
    attachLocalTracksToPeer,
    createPeerConnection,
    myUserId,
    sendOfferToPeer,
    unlockRemotePlayback,
  ]);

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
    mountedRef.current = true;
    joinedCallRef.current = false;
    if (rawStopTimerRef.current) {
      clearTimeout(rawStopTimerRef.current);
      rawStopTimerRef.current = null;
    }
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
      await iceReadyRef.current;
      if (cancelled) return;
      setMediaConnState((prev) => (prev === "connected" ? prev : "connecting"));
      const pc = createPeerConnection(targetId);
      await attachLocalTracksToPeer(pc, { createMissingTransceivers: true });
      await sendOfferToPeer(targetId, pc);
    };

    const onSignal = async ({ conversationId: cid, fromUserId, data } = {}) => {
      if (String(cid) !== conversationId || !fromUserId || !data) return;
      const uid = String(fromUserId);
      if (uid === myUserId) return;
      await iceReadyRef.current;
      if (cancelled) return;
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
            // Quan trọng theo chuẩn Unified Plan: gắn local audio/video track SAU setRemoteDescription(offer)
            await attachLocalTracksToPeer(pc, { createMissingTransceivers: false });
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            socket.emit("call.signal", {
              conversationId,
              targetUserId: uid,
              data: { sdp: serializeSdp(pc.localDescription) },
            });
            rebuildRemoteStream(uid);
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
      const dTimer = disconnectTimersRef.current.get(uid);
      if (dTimer) {
        clearTimeout(dTimer);
        disconnectTimersRef.current.delete(uid);
      }
      const pc = peersRef.current.get(uid);
      if (pc) {
        pc.close();
        peersRef.current.delete(uid);
      }
      pendingCandidatesRef.current.delete(uid);
      makingOfferRef.current.delete(uid);
      ignoreOfferRef.current.delete(uid);
      iceRestartedRef.current.delete(uid);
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

    const icePromise = (async () => {
      // Lấy danh sách ICE/TURN Server từ backend (tối đa 5s cho Render cold/network)
      try {
        const iceRes = await api.get("/calls/ice-servers", {
          timeout: 5000,
          silentLoader: true,
        });
        if (!cancelled && Array.isArray(iceRes?.iceServers) && iceRes.iceServers.length) {
          iceServersRef.current = iceRes.iceServers;
          hasTurnRef.current = Boolean(iceRes.hasTurn);
          setHasTurn(Boolean(iceRes.hasTurn));
          setIceServerCount(iceRes.iceServers.length);
          return;
        }
      } catch {
        // fallback STUN bên dưới
      }
      if (!cancelled) {
        iceServersRef.current = FALLBACK_ICE_SERVERS;
        hasTurnRef.current = false;
        setHasTurn(false);
        setIceServerCount(FALLBACK_ICE_SERVERS.length);
      }
    })();
    iceReadyRef.current = icePromise;

    const bootstrapCall = async () => {
      await icePromise;
      if (cancelled) return;

      joinedCallRef.current = true;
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
            fallbackConnectTimer = setTimeout(async () => {
              if (cancelled) return;
              for (const peer of existingOthers) {
                const pid = String(peer.userId);
                if (!peersRef.current.has(pid)) {
                  const pc = createPeerConnection(pid);
                  await attachLocalTracksToPeer(pc, {
                    createMissingTransceivers: true,
                  });
                  await sendOfferToPeer(pid, pc);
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
      mountedRef.current = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (fallbackConnectTimer) clearTimeout(fallbackConnectTimer);
      socket.off("call.state", onCallState);
      socket.off("call.peer-joined", onPeerJoined);
      socket.off("call.signal", onSignal);
      socket.off("call.peer-left", onPeerLeft);
      socket.off("call.rejected", onRejected);
      socket.off("call.transcript", onTranscript);
      if (joinedCallRef.current) {
        socket.emit("call.leave", { conversationId });
        joinedCallRef.current = false;
      }
      // Không dừng rawStream ngay lập tức để React StrictMode dev remount giữ nguyên camera/mic sống;
      // nếu unmount thật sau 120ms thì tự động giải phóng thiết bị!
      cleanupMedia({ stopRawTracks: false });
      rawStopTimerRef.current = setTimeout(() => {
        if (!mountedRef.current) {
          screenStreamRef.current?.getTracks?.().forEach((t) => t.stop());
          screenStreamRef.current = null;
          rawStreamRef.current?.getTracks?.().forEach((t) => t.stop());
          outboundStreamRef.current = null;
        }
      }, 120);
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
    attachLocalTracksToPeer,
    sendOfferToPeer,
    flushPendingCandidates,
    rebuildRemoteStream,
    cleanupMedia,
  ]);

  // Thu thập thông số WebRTC trực tiếp khi người dùng mở bảng chẩn đoán kết nối
  useEffect(() => {
    if (!diagOpen) return;
    let alive = true;
    const collect = async () => {
      const rows = [];
      for (const [uid, pc] of peersRef.current.entries()) {
        const peerName =
          participantsRef.current.find((p) => String(p.userId) === uid)
            ?.displayName || "Đối phương";
        let pathType = "Chưa có đường truyền";
        let rttMs = null;
        let rxAudioKb = 0;
        let rxVideoKb = 0;
        let txAudioKb = 0;
        let txVideoKb = 0;

        try {
          const stats = await pc.getStats();
          let selectedPair = null;
          const candidates = new Map();
          stats.forEach((report) => {
            if (
              report.type === "local-candidate" ||
              report.type === "remote-candidate"
            ) {
              candidates.set(report.id, report);
            } else if (
              report.type === "candidate-pair" &&
              (report.nominated || report.state === "succeeded")
            ) {
              if (!selectedPair || report.nominated) selectedPair = report;
            } else if (report.type === "inbound-rtp") {
              const kb = Math.round((report.bytesReceived || 0) / 1024);
              if (report.kind === "audio") rxAudioKb += kb;
              if (report.kind === "video") rxVideoKb += kb;
            } else if (report.type === "outbound-rtp") {
              const kb = Math.round((report.bytesSent || 0) / 1024);
              if (report.kind === "audio") txAudioKb += kb;
              if (report.kind === "video") txVideoKb += kb;
            }
          });
          if (selectedPair) {
            const loc = candidates.get(selectedPair.localCandidateId);
            const rem = candidates.get(selectedPair.remoteCandidateId);
            const locType = loc?.candidateType || "?";
            const remType = rem?.candidateType || "?";
            const isRelay = locType === "relay" || remType === "relay";
            pathType = isRelay
              ? `TURN Relay (${locType} ↔ ${remType})`
              : `Trực tiếp (${locType} ↔ ${remType})`;
            if (typeof selectedPair.currentRoundTripTime === "number") {
              rttMs = Math.round(selectedPair.currentRoundTripTime * 1000);
            }
          }
        } catch {
          // ignore stats read error
        }

        rows.push({
          uid,
          peerName,
          iceState: pc.iceConnectionState,
          connState: pc.connectionState || pc.iceConnectionState,
          sigState: pc.signalingState,
          pathType,
          rttMs,
          rxAudioKb,
          rxVideoKb,
          txAudioKb,
          txVideoKb,
        });
      }
      if (alive) setDiagRows(rows);
    };
    collect();
    const timer = setInterval(collect, 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [diagOpen]);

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

    joinedCallRef.current = false;
    socket.emit("call.leave", { conversationId });
    cleanupMedia({ stopRawTracks: true });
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
                <button
                  type="button"
                  className={`zcall-conn-badge is-${
                    remotePeers.length === 0
                      ? hasTurn
                        ? "ready"
                        : "failed"
                      : mediaConnState
                  }`}
                  title="Bấm để xem chẩn đoán TURN/WebRTC & kết nối lại media"
                  onClick={() => setDiagOpen((v) => !v)}
                >
                  {mediaConnState === "failed" ||
                  (remotePeers.length === 0 && !hasTurn) ? (
                    <AlertTriangle size={12} />
                  ) : (
                    <Wifi size={12} />
                  )}
                  <span className="zcall-conn-badge-text">
                    {remotePeers.length === 0
                      ? hasTurn
                        ? "TURN sẵn sàng"
                        : "Thiếu TURN"
                      : mediaConnState === "connected"
                        ? "Media ổn định"
                        : mediaConnState === "failed"
                          ? "Lỗi kết nối media"
                          : "Đang bắt tay media…"}
                  </span>
                </button>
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

            {/* Bảng chẩn đoán WebRTC / TURN trực tiếp (1 chạm để kiểm tra Production) */}
            {diagOpen && (
              <div className="zcall-diag-popover" role="region" aria-label="Chẩn đoán đường truyền cuộc gọi">
                <div className="zcall-diag-head">
                  <strong>
                    <Wifi size={14} />
                    Chẩn đoán WebRTC &amp; TURN
                  </strong>
                  <button
                    type="button"
                    className="zcall-diag-close"
                    aria-label="Đóng bảng chẩn đoán"
                    onClick={() => setDiagOpen(false)}
                  >
                    <X size={14} />
                  </button>
                </div>
                <div className="zcall-diag-summary">
                  <span>
                    TURN Server:{" "}
                    <b className={hasTurn ? "is-ok" : "is-warn"}>
                      {hasTurn
                        ? `Đã bật (${iceServerCount} máy chủ ICE)`
                        : `Chưa bật (chỉ ${iceServerCount} STUN)`}
                    </b>
                  </span>
                  {!hasTurn && (
                    <small className="zcall-diag-hint">
                      Kiểm tra lại biến môi trường METERED_TURN_URL trên Render (chỉ dán URL bắt đầu bằng https://…).
                    </small>
                  )}
                </div>
                {diagRows.length === 0 ? (
                  <p className="zcall-diag-empty">
                    Đang chờ đối phương vào phòng để thiết lập phiên WebRTC…
                  </p>
                ) : (
                  <div className="zcall-diag-list">
                    {diagRows.map((row) => (
                      <div key={row.uid} className="zcall-diag-peer">
                        <div className="zcall-diag-peer-top">
                          <b>{row.peerName}</b>
                          <span className={`zcall-diag-pill is-${row.iceState}`}>
                            ICE: {row.iceState} · {row.sigState}
                          </span>
                        </div>
                        <div className="zcall-diag-metrics">
                          <span>
                            Đường truyền: <b>{row.pathType}</b>
                            {row.rttMs != null ? ` · ${row.rttMs} ms` : ""}
                          </span>
                          <span>
                            Nhận về: <b>Loa {row.rxAudioKb} KB</b> ·{" "}
                            <b>Video {row.rxVideoKb} KB</b>
                          </span>
                          <span>
                            Gửi đi: <b>Mic {row.txAudioKb} KB</b> ·{" "}
                            <b>Video {row.txVideoKb} KB</b>
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <div className="zcall-diag-actions">
                  <button
                    type="button"
                    className="zcall-diag-btn"
                    onClick={forceReconnectMedia}
                  >
                    <RefreshCw size={13} />
                    Kết nối lại media
                  </button>
                  <button
                    type="button"
                    className="zcall-diag-btn is-secondary"
                    onClick={unlockRemotePlayback}
                  >
                    <Volume2 size={13} />
                    Kích hoạt loa/video
                  </button>
                </div>
              </div>
            )}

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
                <button
                  type="button"
                  className="zcall-top-btn zcall-ai-close-btn"
                  aria-label="Đóng bảng AI Thư ký"
                  onClick={() => setAiNotesOpen(false)}
                >
                  <X size={16} />
                </button>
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
