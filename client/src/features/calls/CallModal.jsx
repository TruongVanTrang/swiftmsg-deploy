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
} from "lucide-react";
import { api } from "../../shared/api";
import { socket } from "../../shared/socket";
import { pushToast } from "../../shared/toastBus";
import { ProtectedImage } from "../../shared/ProtectedImage";
import { getAvatarTone, getInitials } from "../../shared/mediaUtils";
import { createCallAudioPipeline } from "./callAudio";

const ICE_SERVERS = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

function ScreenStageVideo({ stream, muted = false }) {
  const videoRef = useRef(null);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = stream || null;
    }
  }, [stream]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted={muted}
      className="zcall-present-video"
    />
  );
}

function RemoteTile({ participant, stream, token, isPresenting = false, compact = false }) {
  const videoRef = useRef(null);
  const audioRef = useRef(null);
  const tone = getAvatarTone(participant.userId || participant.displayName);
  const hasVideo = Boolean(
    !isPresenting &&
      participant.camOn &&
      stream?.getVideoTracks?.().some((t) => t.enabled),
  );

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    }
    if (audioRef.current && stream) {
      audioRef.current.srcObject = stream;
    }
  }, [stream, hasVideo]);

  return (
    <div
      className={`zcall-tile ${hasVideo ? "has-video" : ""} ${compact ? "is-compact" : ""} ${
        isPresenting ? "is-presenter-tile" : ""
      }`}
    >
      {stream && <audio ref={audioRef} autoPlay playsInline />}
      {hasVideo ? (
        <video ref={videoRef} autoPlay playsInline className="zcall-tile-video" />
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

  // AI Tóm tắt cuộc gọi nhóm
  const [aiNotesOpen, setAiNotesOpen] = useState(isGroup);
  const [speechActive, setSpeechActive] = useState(false);
  const [speechSupported] = useState(
    () =>
      typeof window !== "undefined" &&
      Boolean(window.SpeechRecognition || window.webkitSpeechRecognition),
  );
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
  const audioPipelineRef = useRef(null);
  const localVideoRef = useRef(null);
  const presentStageRef = useRef(null);
  const peersRef = useRef(new Map());
  const recognitionRef = useRef(null);
  const secondsRef = useRef(0);
  const cleanedUpRef = useRef(false);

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

  // Khởi tạo Audio Pipeline khử tiếng ồn + Outbound MediaStream + WebRTC Signaling
  const createPeerConnection = useCallback(
    (targetUserId) => {
      const uid = String(targetUserId);
      if (peersRef.current.has(uid)) return peersRef.current.get(uid);
      const pc = new RTCPeerConnection(ICE_SERVERS);

      const outbound = outboundStreamRef.current;
      if (outbound) {
        for (const track of outbound.getTracks()) {
          pc.addTrack(track, outbound);
        }
      }

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          socket.emit("call.signal", {
            conversationId,
            targetUserId: uid,
            data: { candidate: e.candidate },
          });
        }
      };

      pc.ontrack = (e) => {
        const [stream] = e.streams;
        if (stream) {
          setRemoteStreams((prev) => ({ ...prev, [uid]: stream }));
        }
      };

      pc.onconnectionstatechange = () => {
        if (["failed", "closed", "disconnected"].includes(pc.connectionState)) {
          // Giữ peer cho tới khi peer-left để tránh chớp khi ICE reconnect
        }
      };

      peersRef.current.set(uid, pc);
      return pc;
    },
    [conversationId],
  );

  const cleanupMedia = useCallback(() => {
    if (cleanedUpRef.current) return;
    cleanedUpRef.current = true;
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    for (const pc of peersRef.current.values()) {
      try {
        pc.close();
      } catch {
        // ignore
      }
    }
    peersRef.current.clear();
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
        try {
          const videoSender =
            pc.getSenders().find((s) => s.track?.kind === "video") ||
            pc
              .getTransceivers()
              .find((tr) => tr.receiver?.track?.kind === "video")?.sender;

          if (videoSender) {
            await videoSender.replaceTrack(nextVideoTrack || null);
          } else if (nextVideoTrack && outbound) {
            pc.addTrack(nextVideoTrack, outbound);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            socket.emit("call.signal", {
              conversationId,
              targetUserId: targetId,
              data: { sdp: pc.localDescription },
            });
          }
        } catch {
          // ignore transient peer renegotiation error
        }
      }
    },
    [conversationId],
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
    setCallError("");
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setCallError("Trình duyệt hiện tại không hỗ trợ chia sẻ màn hình.");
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
        // Người dùng bấm Hủy trong hộp thoại chọn cửa sổ của trình duyệt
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

    // Dừng luồng chia sẻ cũ nếu người dùng đang đổi sang cửa sổ/tab khác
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

    // Tự động dừng chia sẻ khi người dùng bấm nút "Stop sharing" trên thanh trình duyệt
    screenTrack.onended = () => {
      stopScreenShare();
    };

    await syncVideoTrackToPeers(screenTrack);
    socket.emit("call.media-state", {
      conversationId,
      screenSharing: true,
    });
    pushToast("Bạn đang chia sẻ màn hình với mọi người", "success");
  }, [conversationId, stopScreenShare, syncVideoTrackToPeers]);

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

  useEffect(() => {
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
    }

    // Đo mức âm thanh voice meter cho avatar của chính mình
    let rafId;
    const pollLevel = () => {
      setVoiceLevel(pipeline.getLevel());
      rafId = requestAnimationFrame(pollLevel);
    };
    pollLevel();

    // Thông báo server tham gia / bắt đầu cuộc gọi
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
        if (!res?.ok) {
          setCallError(res?.message || "Không thể kết nối cuộc gọi");
          return;
        }
        setParticipants(res.call?.participants || []);
        setStatusText(
          (res.call?.participants?.length || 1) > 1
            ? "Đang trong cuộc gọi"
            : isGroup
              ? "Đang đổ chuông mời thành viên nhóm…"
              : "Đang đổ chuông…",
        );
      },
    );

    const onCallState = (state) => {
      if (String(state?.conversationId) !== conversationId) return;
      setParticipants(state.participants || []);
      if ((state.participants?.length || 0) > 1) {
        setStatusText("Đang kết nối trò chuyện");
      }
    };

    const onPeerJoined = async ({ conversationId: cid, participant } = {}) => {
      if (String(cid) !== conversationId || !participant) return;
      const targetId = String(participant.userId);
      if (targetId === String(user._id)) return;
      try {
        const pc = createPeerConnection(targetId);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit("call.signal", {
          conversationId,
          targetUserId: targetId,
          data: { sdp: pc.localDescription },
        });
      } catch {
        // ignore signaling race
      }
    };

    const onSignal = async ({ conversationId: cid, fromUserId, data } = {}) => {
      if (String(cid) !== conversationId || !fromUserId || !data) return;
      const pc = createPeerConnection(fromUserId);
      try {
        if (data.sdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
          if (data.sdp.type === "offer") {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            socket.emit("call.signal", {
              conversationId,
              targetUserId: fromUserId,
              data: { sdp: pc.localDescription },
            });
          }
        } else if (data.candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
        }
      } catch {
        // ignore stale ICE candidate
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

    socket.on("call.state", onCallState);
    socket.on("call.peer-joined", onPeerJoined);
    socket.on("call.signal", onSignal);
    socket.on("call.peer-left", onPeerLeft);
    socket.on("call.rejected", onRejected);
    socket.on("call.transcript", onTranscript);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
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
    user._id,
    createPeerConnection,
    cleanupMedia,
  ]);

  // Đồng bộ gắn video preview camera khi bật cam, đổi bố cục trình chiếu hoặc phóng to/thu nhỏ
  useEffect(() => {
    if (!minimized && camOn && localVideoRef.current && rawStreamRef.current) {
      localVideoRef.current.srcObject = rawStreamRef.current;
    }
  }, [camOn, minimized, screenSharing, participants.length]);

  // Web Speech API (vi-VN) tự động ghi chép lời nói cho AI tóm tắt cuộc gọi nhóm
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
    const next = !noiseSuppression;
    setNoiseSuppression(next);
    await audioPipelineRef.current?.setNoiseSuppression?.(next);
    socket.emit("call.media-state", {
      conversationId,
      noiseSuppression: next,
    });
  };

  const toggleCamera = async () => {
    setCallError("");
    const next = !camOn;
    const raw = rawStreamRef.current;
    let camTrack = raw
      ?.getVideoTracks?.()
      .find((t) => t.readyState === "live");

    if (next && !camTrack) {
      // Xin quyền bật Camera trực tiếp ngay trong cuộc gọi thoại
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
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
    // Chỉ cập nhật video track gửi đi nếu hiện không chia sẻ màn hình
    if (!screenSharingRef.current) {
      await syncVideoTrackToPeers(next ? camTrack || null : null);
    }
    socket.emit("call.media-state", { conversationId, camOn: next });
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

  const runAiCallSummary = async () => {
    if (!isGroup || summarizing) return;
    setSummarizing(true);
    setCallError("");
    try {
      const names = participants.length
        ? participants.map((p) => p.displayName)
        : [user.displayName];
      const res = await api.post(`/groups/${conversationId}/ai/call-summary`, {
        durationSeconds: secondsRef.current,
        participants: names,
        transcriptLines: transcriptLines.map(({ speaker, text, time }) => ({
          speaker,
          text,
          time,
        })),
      });
      setSummaryDone("Đã tạo biên bản tóm tắt AI và gửi vào khung chat nhóm!");
      onSummaryPosted?.(res);
    } catch (err) {
      setCallError(err.message || "Không thể tóm tắt cuộc gọi");
    } finally {
      setSummarizing(false);
    }
  };

  const handleEndCall = async () => {
    socket.emit("call.leave", { conversationId });
    cleanupMedia();
    onEnded?.();
  };

  const formatTimer = (sec) => {
    const m = String(Math.floor(sec / 60)).padStart(2, "0");
    const s = String(sec % 60).padStart(2, "0");
    return `${m}:${s}`;
  };

  const remotePeers = participants.filter(
    (p) => String(p.userId) !== String(user._id),
  );
  const remotePresenter = [...remotePeers]
    .filter((p) => p.screenSharing)
    .sort((a, b) => (b.screenSharingAt || 0) - (a.screenSharingAt || 0))[0];
  const activePresenter = screenSharing
    ? {
        isSelf: true,
        userId: String(user._id),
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

  // Thanh nổi thu nhỏ kiểu Google Meet / Zalo Call
  if (minimized) {
    return (
      <div className="zcall-mini-pill" role="region" aria-label="Cuộc gọi đang diễn ra">
        <span className="zcall-mini-dot" />
        <div className="zcall-mini-info">
          <b>{conversation.name}</b>
          <small>
            {formatTimer(seconds)} ·{" "}
            {screenSharing
              ? "Đang chia sẻ màn hình"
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
    );
  }

  return (
    <div className="zcall-overlay" role="dialog" aria-modal="true" aria-label="Màn hình cuộc gọi">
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
                  {isGroup ? ` · ${Math.max(1, participants.length)} người trong phòng` : ""}
                </small>
              </div>
            </div>
            <div className="zcall-topbar-right">
              {noiseSuppression && (
                <span className="zcall-ns-badge">
                  <AudioLines size={13} />
                  Khử tiếng ồn đang bật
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
                      <span>{hideSelfPreview ? "Hiện xem trước" : "Ẩn xem trước"}</span>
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
                    {isStageFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                    <span>{isStageFullscreen ? "Thoát toàn màn hình" : "Toàn màn hình"}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Chế độ Trình chiếu Google Meet (Sân khấu chính + Dải thành viên bên phải) */}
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
                      Bản xem trước đã được ẩn để tránh hiệu ứng lặp vô tận khi chia sẻ
                      cùng cửa sổ trình duyệt.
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
                ) : activePresenter.stream ? (
                  <>
                    <ScreenStageVideo
                      stream={activePresenter.stream}
                      muted={activePresenter.isSelf}
                    />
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
                        title={isStageFullscreen ? "Thoát toàn màn hình" : "Xem toàn màn hình"}
                        onClick={toggleStageFullscreen}
                      >
                        {isStageFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="zcall-present-hidden-card">
                    <LoaderCircle size={26} className="spin" />
                    <strong>Đang tải hình ảnh chia sẻ màn hình…</strong>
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
            /* Lưới Video / Avatar thành viên tiêu chuẩn */
            <div
              className={`zcall-grid count-${Math.min(4, Math.max(1, remotePeers.length + 1))}`}
            >
              {renderSelfTile(false)}

              {/* Ô đối phương đang chờ nếu 1-1 chưa ai bắt máy */}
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

              {/* Các thành viên từ xa đã tham gia */}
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

          {/* Thanh điều khiển đáy kiểu Google Meet */}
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
              <span>{camOn ? <Video size={22} /> : <VideoOff size={22} />}</span>
              <small>{camOn ? "Tắt cam" : "Bật cam"}</small>
            </button>

            <button
              type="button"
              className={`zcall-ctrl-btn ${screenSharing ? "is-on-present" : ""}`}
              onClick={() => (screenSharing ? stopScreenShare() : startScreenShare())}
            >
              <span>
                {screenSharing ? <MonitorOff size={22} /> : <MonitorUp size={22} />}
              </span>
              <small>{screenSharing ? "Dừng chia sẻ" : "Chia sẻ màn hình"}</small>
            </button>

            <button
              type="button"
              className={`zcall-ctrl-btn ${noiseSuppression ? "is-on-teal" : ""}`}
              onClick={toggleNoiseSuppression}
            >
              <span>
                <AudioLines size={22} />
              </span>
              <small>{noiseSuppression ? "Khử ồn: Bật" : "Khử ồn: Tắt"}</small>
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
                <small>AI Tóm tắt</small>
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

        {/* Panel AI Ghi chép & Tóm tắt Cuộc gọi Nhóm */}
        {isGroup && aiNotesOpen && (
          <aside className="zcall-ai-side">
            <div className="zcall-ai-head">
              <div>
                <h3>
                  <Sparkles size={16} />
                  AI Tóm tắt cuộc gọi nhóm
                </h3>
                <small>Ghi nhận lời thoại &amp; tổng hợp biên bản tự động</small>
              </div>
            </div>

            <div className="zcall-ai-rec-bar">
              {speechSupported ? (
                <button
                  type="button"
                  className={`zcall-speech-btn ${speechActive ? "is-recording" : ""}`}
                  onClick={() => setSpeechActive((v) => !v)}
                >
                  <Radio size={14} />
                  {speechActive
                    ? "Đang nghe & ghi lời thoại (Tiếng Việt)…"
                    : "Bật ghi lời thoại tự động"}
                </button>
              ) : (
                <small className="zcall-speech-note">
                  Trình duyệt chưa hỗ trợ nhận diện giọng nói tự động — bạn có
                  thể nhập nhanh ý chính bên dưới để AI tổng hợp.
                </small>
              )}
            </div>

            <div className="zcall-transcript-list">
              {transcriptLines.length === 0 ? (
                <div className="zcall-transcript-empty">
                  <Sparkles size={22} />
                  <p>
                    Bật <b>Ghi lời thoại tự động</b> hoặc gõ ghi chú trao đổi
                    bên dưới, sau đó bấm <b>Tạo tóm tắt AI</b> để gửi biên bản
                    vào khung chat nhóm.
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
                placeholder="Ghi chú nhanh nội dung đang bàn…"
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
                  AI đang tổng hợp biên bản…
                </>
              ) : (
                <>
                  <Sparkles size={15} />
                  Tóm tắt cuộc gọi &amp; gửi vào nhóm
                </>
              )}
            </button>
          </aside>
        )}
      </div>
    </div>
  );
}
