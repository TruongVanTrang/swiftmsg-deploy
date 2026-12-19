import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import {
  MessageCircle,
  UserPlus,
  Settings,
  UserRound,
  UsersRound,
  Search,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  Sparkles,
  ChevronUp,
  ChevronDown,
  X as CloseIcon,
  WifiOff,
  ArrowDown,
  ArrowLeft,
  Download,
  Upload,
  Check,
  ShieldAlert,
  FileText,
  Phone,
  Video,
  PhoneIncoming,
  PhoneOff,
  Moon,
  Sun,
} from "lucide-react";
import ConversationList from "../features/conversations/ConversationList";
import ConversationInfoDrawer from "../features/conversations/ConversationInfoDrawer";
import AuthPage from "../features/auth/AuthPage";
import FriendsDialog from "../features/friends/FriendsDialog";
import CreateGroupDialog from "../features/groups/CreateGroupDialog";
import CreatePollDialog from "../features/polls/CreatePollDialog";
import ScheduleMessageDialog from "../features/scheduled/ScheduleMessageDialog";
import MessageSearchDialog from "../features/messages/MessageSearchDialog";
import MessageBubble from "../features/messages/MessageBubble";
import Composer from "../features/messages/Composer";
import GroupAiPanel from "../features/ai/GroupAiPanel";
import ProfilePage from "../features/users/ProfilePage";
import CallPermissionModal from "../features/calls/CallPermissionModal";
import CallModal from "../features/calls/CallModal";
import { startIncomingRingtone } from "../features/calls/callAudio";
import { api, setAccessToken, refreshSession } from "../shared/api";
import { socket } from "../shared/socket";
import { ProtectedImage } from "../shared/ProtectedImage";
import SwiftMsgLogo, { SwiftMsgMark } from "../shared/SwiftMsgLogo";
import {
  SwiftMsgLoader,
  GlobalSlowLoader,
  ChatFeedSkeleton,
} from "../shared/SwiftMsgLoader";
import ToastStack from "../shared/ToastStack";
import { pushToast } from "../shared/toastBus";
import {
  clearProtectedImageCache,
  formatDateDivider,
  getAvatarTone,
  getInitials,
} from "../shared/mediaUtils";

const DEFAULT_CHAT_LABELS = [
  { id: "do-an", name: "Đồ án", color: "#0f9d58" },
  { id: "cong-viec", name: "Công việc", color: "#0284c7" },
  { id: "ban-be", name: "Bạn bè", color: "#d97706" },
  { id: "quan-trong", name: "Quan trọng", color: "#dc2626" },
];

export default function App() {
  const feedRef = useRef(null);
  const shouldScrollBottomRef = useRef(false);
  const isNearBottomRef = useRef(true);
  const selectedConversation = useRef(null);
  const currentPage = useRef("chat");
  const listRequest = useRef(0);
  const activeSnapshot = useRef(null);
  const currentUserId = useRef(null);
  const highlightTimerRef = useRef(null);
  const typingExpireTimers = useRef(new Map());

  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState("chat");
  const [socketConnected, setSocketConnected] = useState(true);
  const [slowDisconnect, setSlowDisconnect] = useState(false);
  const setNotice = useCallback((msg) => {
    if (msg) pushToast(msg, "success");
  }, []);
  const setError = useCallback((msg) => {
    if (msg) pushToast(msg, "error", 4200);
  }, []);

  const [items, setItems] = useState([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [active, setActive] = useState(null);
  const [conversationLoading, setConversationLoading] = useState(false);

  const [messages, setMessages] = useState([]);
  const [pendingMessages, setPendingMessages] = useState([]);
  const [pins, setPins] = useState([]);
  const [pinsExpanded, setPinsExpanded] = useState(false);
  const [requests, setRequests] = useState([]);
  const [conversationFiles, setConversationFiles] = useState([]);
  const [conversationLinks, setConversationLinks] = useState([]);
  const [friendships, setFriendships] = useState([]);

  const [strangersTab, setStrangersTab] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [activeLabelId, setActiveLabelId] = useState("");
  const [query, setQuery] = useState("");
  const [localTheme, setLocalTheme] = useState(
    () => localStorage.getItem("swiftmsg_theme") || "",
  );

  const chatLabels = user?.settings?.chatLabels?.length
    ? user.settings.chatLabels
    : DEFAULT_CHAT_LABELS;

  const themeMode = localTheme || user?.settings?.theme || "light";

  useEffect(() => {
    const resolved =
      themeMode === "system"
        ? window.matchMedia?.("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : themeMode;
    document.documentElement.dataset.theme = resolved;
    localStorage.setItem("swiftmsg_theme", themeMode);
  }, [themeMode]);

  const handleToggleTheme = async () => {
    const next = themeMode === "dark" ? "light" : "dark";
    setLocalTheme(next);
    if (user) {
      try {
        const updated = await api.patch("/users/me", { theme: next });
        setUser(updated);
      } catch {
        // Vẫn giữ theme cục bộ nếu lưu lỗi tạm thời
      }
    }
  };

  const handleToggleConvLabel = async (conv, labelId) => {
    if (!conv?._id) return;
    const current = conv.labelIds || [];
    const removing = current.includes(labelId);
    if (!removing && current.length >= 2) {
      pushToast("Chỉ được chọn tối đa 2 thẻ phân loại cho mỗi hội thoại", "info");
      return;
    }
    const nextIds = removing
      ? current.filter((id) => id !== labelId)
      : [...current, labelId];
    try {
      const res = await api.patch(`/conversations/${conv._id}/preferences`, {
        labelIds: nextIds,
      });
      const updatedIds = res.labelIds || nextIds;
      setItems((prev) =>
        prev.map((item) =>
          item._id === conv._id ? { ...item, labelIds: updatedIds } : item,
        ),
      );
      setActive((prev) =>
        prev && prev._id === conv._id
          ? { ...prev, labelIds: updatedIds }
          : prev,
      );
    } catch (err) {
      setError(err.message);
    }
  };

  const [text, setText] = useState("");
  const [reply, setReply] = useState(null);
  const [pendingFile, setPendingFile] = useState(null);
  const [uploadState, setUploadState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);
  const [callPreflight, setCallPreflight] = useState(null);
  const [activeCall, setActiveCall] = useState(null);
  const [incomingCall, setIncomingCall] = useState(null);
  const [ongoingCallsByConv, setOngoingCallsByConv] = useState({});
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const [onlineUserIds, setOnlineUserIds] = useState(() => new Set());
  const [typingByConversation, setTypingByConversation] = useState({});

  const [friendsOpen, setFriendsOpen] = useState(false);
  const [incomingFriendCount, setIncomingFriendCount] = useState(0);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [pollDialogOpen, setPollDialogOpen] = useState(false);
  const [creatingPoll, setCreatingPoll] = useState(false);
  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false);
  const [schedulingBusy, setSchedulingBusy] = useState(false);
  const [scheduledItems, setScheduledItems] = useState([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [chatSearch, setChatSearch] = useState(null);
  const [highlightedId, setHighlightedId] = useState(null);
  const [recallTarget, setRecallTarget] = useState(null);
  const [infoOpen, setInfoOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1320 : true,
  );
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [imagePreview, setImagePreview] = useState(null);
  const [textDialog, setTextDialog] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [choices, setChoices] = useState([]);
  const [dialogFilter, setDialogFilter] = useState("");
  const [searchTerm, setSearchTerm] = useState("");

  const isOwner = active?.members?.some(
    (m) => m.userId?._id === user?._id && m.role === "owner",
  );
  const isDeputy = active?.members?.some(
    (m) => m.userId?._id === user?._id && m.role === "deputy",
  );

  const askText = (title, initial, submit) =>
    setTextDialog({ title, value: initial, submit });

  const choose = (title, rows, action) => {
    setChoices(rows);
    setDialogFilter("");
    setSearchTerm("");
    setDialog({ title, action });
  };

  const attempt = useCallback(
    async (fn) => {
      try {
        return await fn();
      } catch (e) {
        setError(e.message);
      }
    },
    [setError],
  );

  const findPeople = () =>
    choose("Chọn người dùng", [], async (p) => {
      await api.post(`/conversations/${active._id}/join-requests`, {
        candidateId: p._id,
      });
      if (isOwner || isDeputy) {
        setRequests(await api.get(`/conversations/${active._id}/join-requests`));
      }
      setNotice("Đã gửi đề xuất thêm thành viên");
    });

  const signed = useCallback((data) => {
    if (currentUserId.current !== data.user._id) {
      clearProtectedImageCache();
      setActive(null);
      selectedConversation.current = null;
      activeSnapshot.current = null;
      setListLoading(true);
      setListError("");
      setMessages([]);
      setPendingMessages([]);
      setItems([]);
      setStrangersTab(false);
      setPage("chat");
      currentPage.current = "chat";
      setFriendsOpen(false);
    }
    currentUserId.current = data.user._id;
    setUser(data.user);
    setToken(data.accessToken);
    setAccessToken(data.accessToken);
  }, []);

  const refresh = useCallback(async () => {
    const request = ++listRequest.current;
    const principal = currentUserId.current;
    try {
      const list = await api.get("/conversations");
      if (
        request === listRequest.current &&
        principal === currentUserId.current
      ) {
        setItems(list);
        setListError("");
        setListLoading(false);
        const snapshot = activeSnapshot.current;
        if (snapshot) {
          const updated = list.find((c) => c._id === snapshot._id);
          if (updated) {
            if (updated.stranger !== snapshot.stranger) {
              setStrangersTab(updated.stranger);
            }
            activeSnapshot.current = updated;
            setActive(updated);
          } else {
            selectedConversation.current = null;
            activeSnapshot.current = null;
            setActive(null);
            setMessages([]);
          }
        }
      }
      return list;
    } catch (err) {
      if (
        request === listRequest.current &&
        principal === currentUserId.current
      ) {
        setListError(err.message);
        setListLoading(false);
      }
      throw err;
    }
  }, []);

  const loadSideAssets = useCallback(async (conv) => {
    if (!conv?._id) return;
    const canReview = conv.members?.some(
      (m) =>
        m.userId?._id === currentUserId.current &&
        ["owner", "deputy"].includes(m.role),
    );
    const [files, links, joinReqs, schedRows] = await Promise.all([
      api.get(`/conversations/${conv._id}/attachments`).catch(() => []),
      api.get(`/conversations/${conv._id}/links`).catch(() => []),
      canReview
        ? api.get(`/conversations/${conv._id}/join-requests`).catch(() => [])
        : [],
      api.get(`/conversations/${conv._id}/scheduled`).catch(() => []),
    ]);
    if (selectedConversation.current === conv._id) {
      setConversationFiles(files);
      setConversationLinks(links);
      setRequests(joinReqs);
      setScheduledItems(schedRows);
    }
  }, []);

  const history = useCallback(async (id) => {
    const [rows, pinRows] = await Promise.all([
      api.get("/conversations/" + id + "/messages"),
      api.get("/conversations/" + id + "/pins"),
    ]);
    if (selectedConversation.current !== id) return;
    setMessages(rows);
    setPins(pinRows);
    if (!document.hidden && currentPage.current === "chat") {
      await api.put("/conversations/" + id + "/read-position", {
        lastReadSeq: rows.at(-1)?.seq || 0,
      });
    }
  }, []);

  const refreshFriendships = useCallback(async () => {
    const uid = currentUserId.current;
    if (!uid) return;
    try {
      const rows = await api.get("/friendships");
      setFriendships(rows);
      const count = rows.filter(
        (f) => f.status === "pending" && String(f.requestedBy) !== String(uid),
      ).length;
      setIncomingFriendCount(count);
    } catch {
      // Bỏ qua lỗi mạng tạm thời
    }
  }, []);

  useEffect(() => {
    refreshSession()
      .then(signed)
      .catch(() => { })
      .finally(() => setLoading(false));
  }, [signed]);

  useEffect(() => {
    if (!token) return;
    refresh().catch(() => { });
    socket.auth = { token };
    socket.connect();
    const timer = setInterval(
      () =>
        refreshSession()
          .then(signed)
          .catch(() => {
            setUser(null);
            setToken(null);
            setAccessToken(null);
          }),
      12 * 60 * 1000,
    );
    return () => {
      clearInterval(timer);
      socket.disconnect();
    };
  }, [token, signed, refresh]);

  useEffect(() => {
    const uid = user?._id;
    if (!uid) {
      currentUserId.current = null;
      return;
    }
    currentUserId.current = uid;
    let cancelled = false;
    api
      .get("/friendships")
      .then((rows) => {
        if (cancelled) return;
        setFriendships(rows);
        setIncomingFriendCount(
          rows.filter(
            (f) =>
              f.status === "pending" && String(f.requestedBy) !== String(uid),
          ).length,
        );
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, [user?._id]);

  useEffect(() => {
    if (!user) {
      currentUserId.current = null;
      return;
    }
    const reload = (message) =>
      attempt(async () => {
        const list = await refresh();
        if (active && page === "chat" && !document.hidden) {
          await history(active._id);
          if (message && String(message.conversationId) === String(active._id)) {
            if (message.type === "attachment" || /https?:\/\//i.test(message.content || "")) {
              loadSideAssets(active);
            }
          }
        }
        const convMeta = list?.find(
          (c) => String(c._id) === String(message?.conversationId),
        );
        if (
          message &&
          String(message.senderId?._id || message.senderId) !== user._id &&
          !convMeta?.muted &&
          user.settings?.notificationsEnabled &&
          (document.hidden ||
            page !== "chat" ||
            String(message.conversationId) !== String(active?._id))
        ) {
          const title = convMeta?.name || "Tin nhắn mới";
          const previewText =
            message.type === "attachment"
              ? `Đã gửi tệp: ${message.content}`
              : message.content || "Bạn có tin nhắn mới";
          setNotice(`${title}: ${previewText}`);
          if (
            document.hidden &&
            "Notification" in window &&
            Notification.permission === "granted"
          ) {
            new Notification(title, { body: previewText });
          }
        }
      });

    const refreshList = () => refresh().catch((e) => setError(e.message));
    const connected = () => {
      setSocketConnected(true);
      setSlowDisconnect(false);
      if (active) socket.emit("conversation.join", active._id);
      reload();
    };
    const disconnected = () => setSocketConnected(false);

    const onFriendshipUpdated = () => {
      refreshList();
      refreshFriendships();
    };

    const onPresenceSnapshot = ({ onlineUserIds: ids = [] } = {}) => {
      setOnlineUserIds(new Set(ids.map(String)));
    };
    const onPresenceUpdate = ({ userId: uid, online } = {}) => {
      if (!uid) return;
      setOnlineUserIds((prev) => {
        const next = new Set(prev);
        if (online) next.add(String(uid));
        else next.delete(String(uid));
        return next;
      });
    };

    const onTypingUpdate = ({ conversationId, userId: uid, typing } = {}) => {
      if (!conversationId || !uid || String(uid) === String(user._id)) return;
      const cid = String(conversationId);
      const uKey = String(uid);
      const timerKey = `${cid}:${uKey}`;
      if (typingExpireTimers.current.has(timerKey)) {
        clearTimeout(typingExpireTimers.current.get(timerKey));
        typingExpireTimers.current.delete(timerKey);
      }
      setTypingByConversation((prev) => {
        const current = new Set(prev[cid] || []);
        if (typing) current.add(uKey);
        else current.delete(uKey);
        return { ...prev, [cid]: current };
      });
      if (typing) {
        const t = setTimeout(() => {
          setTypingByConversation((prev) => {
            const current = new Set(prev[cid] || []);
            current.delete(uKey);
            return { ...prev, [cid]: current };
          });
          typingExpireTimers.current.delete(timerKey);
        }, 5000);
        typingExpireTimers.current.set(timerKey, t);
      }
    };

    const onGroupRequest = ({ conversationId } = {}) => {
      refreshList();
      if (active && String(active._id) === String(conversationId)) {
        loadSideAssets(active);
      }
      setNotice("Có đề xuất thành viên mới trong nhóm");
    };

    const onGroupMemberAdded = ({ conversationId } = {}) => {
      refreshList();
      if (active && String(active._id) === String(conversationId)) {
        loadSideAssets(active);
      }
    };

    const onCallIncoming = (payload) => {
      if (!payload?.conversationId) return;
      setOngoingCallsByConv((prev) => ({
        ...prev,
        [String(payload.conversationId)]: payload,
      }));
      if (!activeCall && !callPreflight) {
        setIncomingCall(payload);
      }
    };
    const onCallStateGlobal = (payload) => {
      if (!payload?.conversationId) return;
      setOngoingCallsByConv((prev) => ({
        ...prev,
        [String(payload.conversationId)]: payload,
      }));
    };
    const onCallEndedGlobal = ({ conversationId: cid } = {}) => {
      if (!cid) return;
      const key = String(cid);
      setOngoingCallsByConv((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      setIncomingCall((prev) =>
        prev && String(prev.conversationId) === key ? null : prev,
      );
    };

    socket.on("message.created", reload);
    socket.on("message.updated", reload);
    socket.on("friendship.updated", onFriendshipUpdated);
    socket.on("conversation.updated", refreshList);
    socket.on("conversation.read", refreshList);
    socket.on("presence.snapshot", onPresenceSnapshot);
    socket.on("presence.update", onPresenceUpdate);
    socket.on("typing.update", onTypingUpdate);
    socket.on("group.member-requested", onGroupRequest);
    socket.on("group.member-added", onGroupMemberAdded);
    socket.on("call.incoming", onCallIncoming);
    socket.on("call.state", onCallStateGlobal);
    socket.on("call.ended", onCallEndedGlobal);
    socket.on("connect", connected);
    socket.on("disconnect", disconnected);

    const visible = () => {
      if (!document.hidden && page === "chat") {
        reload();
        refreshFriendships();
      }
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      socket.off("message.created", reload);
      socket.off("message.updated", reload);
      socket.off("friendship.updated", onFriendshipUpdated);
      socket.off("conversation.updated", refreshList);
      socket.off("conversation.read", refreshList);
      socket.off("presence.snapshot", onPresenceSnapshot);
      socket.off("presence.update", onPresenceUpdate);
      socket.off("typing.update", onTypingUpdate);
      socket.off("group.member-requested", onGroupRequest);
      socket.off("group.member-added", onGroupMemberAdded);
      socket.off("call.incoming", onCallIncoming);
      socket.off("call.state", onCallStateGlobal);
      socket.off("call.ended", onCallEndedGlobal);
      socket.off("connect", connected);
      socket.off("disconnect", disconnected);
    };
  }, [active, user, page, activeCall, callPreflight, refresh, history, refreshFriendships, loadSideAssets, attempt, setError, setNotice]);

  // Phát nhạc chuông nhẹ khi có cuộc gọi đến
  useEffect(() => {
    if (!incomingCall) return;
    const stopRing = startIncomingRingtone();
    return () => stopRing();
  }, [incomingCall]);

  const activeTypingCount = active
    ? typingByConversation[String(active._id)]?.size || 0
    : 0;

  useEffect(() => {
    const hasContent =
      messages.length > 0 ||
      pendingMessages.length > 0 ||
      activeTypingCount > 0;
    if (!hasContent) return;
    if (!shouldScrollBottomRef.current && !isNearBottomRef.current) return;
    shouldScrollBottomRef.current = false;
    const scrollToBottom = () => {
      const el = feedRef.current;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    };
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      scrollToBottom();
      raf2 = requestAnimationFrame(scrollToBottom);
    });
    const timer = setTimeout(scrollToBottom, 160);
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      clearTimeout(timer);
    };
  }, [messages, pendingMessages, activeTypingCount]);

  const scrollFeedToBottom = () => {
    isNearBottomRef.current = true;
    if (feedRef.current) {
      feedRef.current.scrollTo({
        top: feedRef.current.scrollHeight,
        behavior: "smooth",
      });
    }
  };

  const handleFeedScroll = () => {
    const el = feedRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = dist < 140;
    setShowScrollBottom(dist > 220);
  };

  const goToMessage = async (id) => {
    const message = await api.get("/messages/" + id);
    setMessages(
      await api.get("/conversations/" + message.conversationId + "/messages", {
        params: { around: message.seq },
      }),
    );
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    setHighlightedId(null);
    requestAnimationFrame(() => {
      setHighlightedId(id);
      document
        .getElementById("message-" + id)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedId((current) => (current === id ? null : current));
    }, 2400);
  };

  const stepChatSearch = async (delta) => {
    if (!chatSearch?.results?.length) return;
    const total = chatSearch.results.length;
    const nextIndex = (chatSearch.index + delta + total) % total;
    const target = chatSearch.results[nextIndex];
    setChatSearch((prev) => (prev ? { ...prev, index: nextIndex } : prev));
    await goToMessage(target._id);
  };

  const submitHeaderSearch = async (e) => {
    e.preventDefault();
    if (!active || !chatSearch) return;
    const trimmed = chatSearch.input.trim();
    if (!trimmed) {
      setChatSearch(null);
      return;
    }
    const rows = await api.get(`/conversations/${active._id}/messages`, {
      params: { q: trimmed },
    });
    const nextIndex = rows.length ? rows.length - 1 : -1;
    setChatSearch({
      query: trimmed,
      input: trimmed,
      results: rows,
      index: nextIndex,
    });
    if (rows.length) {
      await goToMessage(rows[nextIndex]._id);
    }
  };

  const select = async (c) => {
    selectedConversation.current = c._id;
    activeSnapshot.current = c;
    shouldScrollBottomRef.current = true;
    setChatSearch(null);
    setSearchOpen(false);
    setUploadState(null);
    setPendingFile(null);
    setAiPanelOpen(false);
    setPinsExpanded(false);
    setShowScrollBottom(false);
    setActive(c);
    setReply(null);
    setMessages([]);
    setPendingMessages([]);
    setPins([]);
    setRequests([]);
    setConversationFiles([]);
    setConversationLinks([]);
    setConversationLoading(true);
    try {
      await history(c._id);
      if (selectedConversation.current !== c._id) return;
      socket.emit("conversation.join", c._id);
      await loadSideAssets(c);
      await refresh();
    } finally {
      if (selectedConversation.current === c._id) {
        setConversationLoading(false);
      }
    }
  };

  const openChat = async (id) => {
    const conversation = await api.post("/conversations", {
      type: "direct",
      userId: id,
    });
    const target = await api.get("/conversations/" + conversation._id);
    setPage("chat");
    currentPage.current = "chat";
    setQuery("");
    setUnreadOnly(false);
    setStrangersTab(target.stranger);
    await select(target);
  };

  const navigate = (p) =>
    attempt(async () => {
      setPage(p);
      currentPage.current = p;
      setQuery("");
      if (p === "profile") setUser(await api.get("/users/me"));
      await refresh();
    });

  const dispatchTextMessage = async ({
    content,
    replyTo,
    mentions = [],
    clientMessageId = crypto.randomUUID(),
    conversationId = active?._id,
  }) => {
    if (!content.trim() || !conversationId) return;
    const tempId = "temp-" + clientMessageId;
    const optimistic = {
      _id: tempId,
      conversationId,
      senderId: {
        _id: user._id,
        displayName: user.displayName,
        avatarKey: user.avatarKey,
      },
      type: "text",
      content: content.trim(),
      replyToId: replyTo || null,
      clientMessageId,
      mentions,
      createdAt: new Date().toISOString(),
      _optimisticStatus: "sending",
    };

    setPendingMessages((prev) => [
      ...prev.filter((p) => p.clientMessageId !== clientMessageId),
      optimistic,
    ]);
    shouldScrollBottomRef.current = true;

    try {
      await api.post("/conversations/" + conversationId + "/messages", {
        content: content.trim(),
        replyToId: replyTo?._id,
        mentions,
        clientMessageId,
      });
      setPendingMessages((prev) =>
        prev.filter((p) => p.clientMessageId !== clientMessageId),
      );
      shouldScrollBottomRef.current = true;
      await history(conversationId);
      await refresh();
      if (/https?:\/\//i.test(content)) {
        loadSideAssets(activeSnapshot.current);
      }
    } catch (err) {
      setPendingMessages((prev) =>
        prev.map((p) =>
          p.clientMessageId === clientMessageId
            ? { ...p, _optimisticStatus: "failed" }
            : p,
        ),
      );
      setError(err.message || "Không thể gửi tin nhắn");
    }
  };

  const sendText = (mentions = []) => {
    if (!text.trim() || !active) return;
    const outgoing = text;
    const currentReply = reply;
    setText("");
    setReply(null);
    dispatchTextMessage({
      content: outgoing,
      replyTo: currentReply,
      mentions,
    });
  };

  const sendQuickLike = () => {
    if (!active) return;
    dispatchTextMessage({ content: "👍", replyTo: null });
  };

  const askGroupAiInline = async ({ question, file }) => {
    if (!active || active.type !== "group" || !active.aiEnabled) return;
    const conversationId = active._id;
    setAiThinking(true);
    setError("");
    try {
      let attachmentId = null;
      if (file) {
        const form = new FormData();
        form.append("file", file);
        const attachment = await api.post(
          "/attachments?conversationId=" + conversationId,
          form,
        );
        await api.post("/conversations/" + conversationId + "/messages", {
          attachmentId: attachment._id,
          clientMessageId: crypto.randomUUID(),
        });
        attachmentId = attachment._id;
      }
      await api.post(`/groups/${conversationId}/ai/chat`, {
        question,
        attachmentId,
      });
      shouldScrollBottomRef.current = true;
      await history(conversationId);
      await loadSideAssets(activeSnapshot.current);
      await refresh();
    } catch (err) {
      setError(err.message || "Không thể gọi SwiftMsg AI");
    } finally {
      setAiThinking(false);
    }
  };

  const requestCallForConversation = (conv, callType, { isIncoming = false, callerName = "" } = {}) => {
    if (!conv || activeCall) return;
    setCallPreflight({
      conversation: conv,
      callType,
      isIncoming,
      callerName,
    });
  };

  const retryFailedMessage = (failedMsg) => {
    dispatchTextMessage({
      content: failedMsg.content,
      replyTo: failedMsg.replyToId,
      mentions: failedMsg.mentions || [],
      clientMessageId: failedMsg.clientMessageId,
      conversationId: failedMsg.conversationId,
    });
  };

  const uploadAttachment = async (file) => {
    if (!file || !active) return;
    const conversationId = active._id;
    setBusy(true);
    setUploadState({
      file,
      fileName: file.name,
      percent: 0,
      status: "uploading",
      error: "",
    });
    try {
      const form = new FormData();
      form.append("file", file);
      const attachment = await api.post(
        "/attachments?conversationId=" + conversationId,
        form,
        {
          onUploadProgress: (progressEvent) => {
            if (!progressEvent.total) return;
            const percent = Math.min(
              100,
              Math.round((progressEvent.loaded * 100) / progressEvent.total),
            );
            setUploadState((prev) =>
              prev && prev.file === file ? { ...prev, percent } : prev,
            );
          },
        },
      );
      await api.post("/conversations/" + conversationId + "/messages", {
        attachmentId: attachment._id,
        clientMessageId: crypto.randomUUID(),
      });
      setUploadState(null);
      shouldScrollBottomRef.current = true;
      await history(conversationId);
      await loadSideAssets(activeSnapshot.current);
      await refresh();
    } catch (err) {
      setUploadState({
        file,
        fileName: file.name,
        percent: 0,
        status: "error",
        error: err.message || "Tải tệp thất bại",
      });
    } finally {
      setBusy(false);
    }
  };

  const uploadVoice = async ({ file, durationSeconds, waveform }) => {
    if (!file || !active) return;
    const conversationId = active._id;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("durationSeconds", String(durationSeconds || 1));
      if (Array.isArray(waveform) && waveform.length) {
        form.append("waveform", JSON.stringify(waveform));
      }
      const attachment = await api.post(
        "/attachments?conversationId=" + conversationId,
        form,
      );
      await api.post("/conversations/" + conversationId + "/messages", {
        attachmentId: attachment._id,
        voice: true,
        replyToId: reply?._id,
        clientMessageId: crypto.randomUUID(),
      });
      setReply(null);
      shouldScrollBottomRef.current = true;
      await history(conversationId);
      await refresh();
    } catch (err) {
      setError(err.message || "Không thể gửi tin nhắn thoại");
    } finally {
      setBusy(false);
    }
  };

  const download = (m) =>
    attempt(async () => {
      for (const file of await api.get("/messages/" + m._id + "/attachments")) {
        const response = await fetch(
          api.defaults.baseURL + "/attachments/" + file._id + "/content",
          { headers: { Authorization: "Bearer " + token } },
        );
        if (!response.ok) throw Error("Không thể tải tệp");
        const url = URL.createObjectURL(await response.blob()),
          link = document.createElement("a");
        link.href = url;
        link.download = file.originalName;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    });

  const handleReact = (message, emoji) =>
    attempt(async () => {
      const updated = await api.put(`/messages/${message._id}/reactions`, {
        emoji,
      });
      setMessages((prev) =>
        prev.map((m) =>
          m._id === message._id ? { ...m, reactions: updated.reactions } : m,
        ),
      );
    });

  const handleTogglePinConv = (conv) =>
    attempt(async () => {
      const nextPinned = !conv.pinnedAt;
      await api.patch(`/conversations/${conv._id}/preferences`, {
        pinned: nextPinned,
      });
      await refresh();
      setNotice(nextPinned ? "Đã ghim hội thoại lên đầu" : "Đã bỏ ghim hội thoại");
    });

  const handleToggleMuteConv = (conv) =>
    attempt(async () => {
      const nextMuted = !conv.muted;
      await api.patch(`/conversations/${conv._id}/preferences`, {
        muted: nextMuted,
      });
      await refresh();
      setNotice(nextMuted ? "Đã tắt thông báo hội thoại" : "Đã bật thông báo hội thoại");
    });

  const handleMarkReadConv = (conv) =>
    attempt(async () => {
      await api.put(`/conversations/${conv._id}/read-position`, {
        lastReadSeq: conv.nextSeq || 0,
      });
      await refresh();
    });

  const handleStrangerFriendAction = async (targetUserId) => {
    await attempt(async () => {
      const rel = friendships.find(
        (f) =>
          String(f.userLowId?._id || f.userLowId) === String(targetUserId) ||
          String(f.userHighId?._id || f.userHighId) === String(targetUserId),
      );
      if (rel?.status === "pending" && String(rel.requestedBy) !== String(user._id)) {
        await api.patch(`/friendships/${rel._id}`, { status: "accepted" });
        setNotice("Đã chấp nhận lời mời kết bạn! Hội thoại đã chuyển sang Chat chính.");
      } else if (!rel || ["rejected", "cancelled"].includes(rel.status)) {
        await api.post("/friendships", { userId: targetUserId });
        setNotice("Đã gửi lời mời kết bạn");
      }
      await refreshFriendships();
      await refresh();
    });
  };

  // Xác định quan hệ hiện tại với Người lạ trong khung chat
  const strangerBannerState = useMemo(() => {
    if (!active || active.type !== "direct" || !active.stranger || !active.otherUser?._id) {
      return null;
    }
    const targetId = String(active.otherUser._id);
    const rel = friendships.find(
      (f) =>
        String(f.userLowId?._id || f.userLowId) === targetId ||
        String(f.userHighId?._id || f.userHighId) === targetId,
    );
    if (rel?.status === "pending") {
      if (String(rel.requestedBy) === String(user?._id)) {
        return { kind: "outgoing", label: "Đã gửi lời mời kết bạn · Đang chờ đồng ý" };
      }
      return {
        kind: "incoming",
        friendshipId: rel._id,
        label: `${active.name} đã gửi lời mời kết bạn cho bạn`,
      };
    }
    return {
      kind: "none",
      label: "Người này chưa có trong danh sách bạn bè của bạn",
    };
  }, [active, friendships, user?._id]);

  // Ghép tin nhắn thật + tin nhắn optimistic của hội thoại đang mở
  const combinedMessages = useMemo(() => {
    if (!active) return [];
    const activePending = pendingMessages.filter(
      (p) => String(p.conversationId) === String(active._id),
    );
    return [...messages, ...activePending];
  }, [active, messages, pendingMessages]);

  // Danh sách tên thành viên nhóm để highlight @mention
  const groupMentionNames = useMemo(() => {
    if (!active || active.type !== "group") return [];
    return (active.members || [])
      .map((m) => m.userId?.displayName)
      .filter(Boolean);
  }, [active]);

  // Danh sách người đang gõ trong hội thoại đang mở
  const activeTypingNames = useMemo(() => {
    if (!active) return [];
    const set = typingByConversation[active._id];
    if (!set || !set.size) return [];
    return Array.from(set).map((uid) => {
      const m = (active.members || []).find(
        (x) => String(x.userId?._id) === String(uid),
      );
      return m?.userId?.displayName || "Ai đó";
    });
  }, [active, typingByConversation]);

  const pinnedIdSet = useMemo(
    () => new Set(pins.map((p) => String(p.messageId?._id || p.messageId))),
    [pins],
  );

  // Tìm tin nhắn cuối cùng do mình gửi để hiển thị trạng thái Đang gửi / Đã gửi / Đã nhận / Đã xem
  const myUserId = user?._id || "";
  const lastMineIndex = useMemo(() => {
    if (!myUserId) return -1;
    for (let i = combinedMessages.length - 1; i >= 0; i--) {
      const m = combinedMessages[i];
      if (
        m.type !== "system" &&
        String(m.senderId?._id || m.senderId) === String(myUserId)
      ) {
        return i;
      }
    }
    return -1;
  }, [combinedMessages, myUserId]);

  const activeOtherOnline =
    active?.type === "direct" &&
    active?.otherUser?._id &&
    onlineUserIds.has(String(active.otherUser._id));

  const activeGroupOnlineCount =
    active?.type === "group"
      ? (active.members || []).filter(
        (m) => m.userId && onlineUserIds.has(String(m.userId._id)),
      ).length
      : 0;

  useEffect(() => {
    if (!user || socketConnected) return;
    const t = setTimeout(() => setSlowDisconnect(true), 2500);
    return () => clearTimeout(t);
  }, [user, socketConnected]);

  if (loading) {
    return (
      <SwiftMsgLoader
        variant="splash"
        label="Đang khởi động SwiftMsg…"
        onRetry={() => window.location.reload()}
      />
    );
  }
  if (!user)
    return (
      <>
        <ToastStack />
        <GlobalSlowLoader />
        <AuthPage onAuthenticated={signed} />
      </>
    );

  const totalUnreadAll = items.reduce((sum, c) => sum + c.unreadCount, 0);
  const showReconnectOverlay = Boolean(!socketConnected && slowDisconnect);
  const hasRightPanel = Boolean(
    active &&
    (infoOpen || (active.type === "group" && active.aiEnabled && aiPanelOpen)),
  );

  return (
    <div
      className={`shell zshell ${active ? "has-active-chat" : ""} ${
        page === "profile" ? "is-profile-page" : ""
      }`}
    >
      {/* Popup Bạn bè & Tìm SĐT */}
      {friendsOpen && (
        <FriendsDialog
          user={user}
          onClose={() => {
            setFriendsOpen(false);
            refreshFriendships();
          }}
          onChat={async (id) => {
            await openChat(id);
          }}
          renderAvatar={(p) => (
            <ProtectedImage
              path={"/users/" + p._id + "/avatar?v=" + p.avatarKey}
              token={token}
            />
          )}
        />
      )}

      {/* Dialog Thu hồi tin nhắn */}
      {recallTarget && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="recall-dialog-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRecallTarget(null);
          }}
        >
          <section className="dialog recall-dialog">
            <header>
              <h2 id="recall-dialog-title">Thu hồi tin nhắn</h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Đóng"
                onClick={() => setRecallTarget(null)}
              >
                <CloseIcon size={18} />
              </button>
            </header>
            <div className="create-group-body">
              <p className="recall-dialog-desc">
                Chọn cách bạn muốn thu hồi tin nhắn này:
              </p>
              <button
                type="button"
                className="recall-option-btn"
                onClick={() => {
                  const target = recallTarget;
                  setRecallTarget(null);
                  attempt(async () => {
                    await api.patch(`/messages/${target._id}`, {
                      scope: "self",
                    });
                    setNotice("Đã ẩn tin nhắn ở phía bạn");
                    await history(active._id);
                    await refresh();
                  });
                }}
              >
                <strong>Thu hồi ở phía tôi</strong>
                <small>
                  Chỉ ẩn tin nhắn này ở màn hình của bạn. Người khác vẫn xem được.
                </small>
              </button>
              <button
                type="button"
                className="recall-option-btn is-danger"
                onClick={() => {
                  const target = recallTarget;
                  setRecallTarget(null);
                  attempt(async () => {
                    await api.patch(`/messages/${target._id}`, {
                      recalled: true,
                    });
                    setNotice("Đã thu hồi tin nhắn cho cả hai bên");
                    await history(active._id);
                    await loadSideAssets(active);
                    await refresh();
                  });
                }}
              >
                <strong>Thu hồi cho cả hai bên</strong>
                <small>
                  Xóa nội dung tin nhắn này với tất cả mọi người trong cuộc trò chuyện.
                </small>
              </button>
            </div>
            <div className="card-footer create-group-footer">
              <button type="button" onClick={() => setRecallTarget(null)}>
                Hủy
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Dialog Tạo nhóm */}
      {createGroupOpen && (
        <CreateGroupDialog
          user={user}
          onClose={() => setCreateGroupOpen(false)}
          onOpenFriends={() => setFriendsOpen(true)}
          onCreated={async (created) => {
            setNotice(`Đã tạo nhóm "${created.name || "mới"}" thành công`);
            await refresh();
            await select(await api.get("/conversations/" + created._id));
          }}
          renderAvatar={(p) =>
            p.avatarKey ? (
              <ProtectedImage
                path={"/users/" + p._id + "/avatar?v=" + p.avatarKey}
                token={token}
              />
            ) : null
          }
        />
      )}

      {/* Dialog Tìm kiếm tin nhắn */}
      {searchOpen && active && (
        <MessageSearchDialog
          conversation={active}
          initialQuery={chatSearch?.query || ""}
          initialResults={chatSearch?.results || null}
          onClose={() => setSearchOpen(false)}
          onSelectMessage={({ message, query: q, results, index }) =>
            attempt(async () => {
              setChatSearch({ query: q, input: q, results, index });
              await goToMessage(message._id);
            })
          }
        />
      )}

      {/* Dialog nhập văn bản / xác nhận đăng xuất */}
      {textDialog && (
        <div
          className="overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTextDialog(null);
          }}
        >
          <form
            className="dialog text-dialog"
            onSubmit={(e) => {
              e.preventDefault();
              const current = textDialog;
              setTextDialog(null);
              attempt(() => current.submit(current.value));
            }}
          >
            <header>
              <h2>{textDialog.title}</h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Đóng"
                onClick={() => setTextDialog(null)}
              >
                <CloseIcon size={20} />
              </button>
            </header>
            {textDialog.title !== "Đăng xuất tài khoản" ? (
              <label>
                Nhập thông tin
                <input
                  autoFocus
                  required
                  value={textDialog.value}
                  onChange={(e) =>
                    setTextDialog({ ...textDialog, value: e.target.value })
                  }
                />
              </label>
            ) : (
              <p>Bạn có chắc muốn đăng xuất khỏi SwiftMsg?</p>
            )}
            <div className="card-footer">
              <button type="button" onClick={() => setTextDialog(null)}>
                Hủy
              </button>
              <button className="primary">Xác nhận</button>
            </div>
          </form>
        </div>
      )}

      {/* Dialog xác nhận thao tác quản trị nhóm (Ủy quyền / Xóa thành viên) */}
      {confirmDialog && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmDialog(null);
          }}
        >
          <section className="dialog text-dialog">
            <header>
              <h2>{confirmDialog.title}</h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Đóng"
                onClick={() => setConfirmDialog(null)}
              >
                <CloseIcon size={18} />
              </button>
            </header>
            <p className="recall-dialog-desc">{confirmDialog.description}</p>
            <div className="card-footer">
              <button type="button" onClick={() => setConfirmDialog(null)}>
                Hủy
              </button>
              <button
                type="button"
                className={confirmDialog.danger ? "danger" : "primary"}
                onClick={() => {
                  const current = confirmDialog;
                  setConfirmDialog(null);
                  attempt(current.onConfirm);
                }}
              >
                {confirmDialog.confirmLabel || "Xác nhận"}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Popup Cuộc gọi đến kiểu Zalo */}
      {incomingCall && !activeCall && !callPreflight && (
        <div className="zincoming-call-toast" role="alertdialog" aria-label="Cuộc gọi đến">
          <div className="zincoming-call-info">
            <span className="zincoming-call-icon">
              <PhoneIncoming size={20} />
            </span>
            <div>
              <b>{incomingCall.callerName || "Cuộc gọi đến"}</b>
              <small>
                {incomingCall.callType === "video"
                  ? "Đang gọi video cho bạn…"
                  : "Đang gọi thoại cho bạn…"}
              </small>
            </div>
          </div>
          <div className="zincoming-call-actions">
            <button
              type="button"
              className="zincoming-reject"
              title="Từ chối"
              onClick={() => {
                socket.emit("call.reject", {
                  conversationId: incomingCall.conversationId,
                });
                setIncomingCall(null);
              }}
            >
              <PhoneOff size={17} />
            </button>
            <button
              type="button"
              className="zincoming-accept"
              title="Kiểm tra quyền & Nghe máy"
              onClick={async () => {
                const payload = incomingCall;
                setIncomingCall(null);
                let targetConv = items.find(
                  (c) => String(c._id) === String(payload.conversationId),
                );
                if (!targetConv) {
                  targetConv = await api
                    .get(`/conversations/${payload.conversationId}`)
                    .catch(() => null);
                }
                if (targetConv) {
                  requestCallForConversation(targetConv, payload.callType, {
                    isIncoming: true,
                    callerName: payload.callerName,
                  });
                }
              }}
            >
              <Phone size={17} />
              <span>Nghe máy</span>
            </button>
          </div>
        </div>
      )}

      {/* Modal tạo bình chọn nhóm */}
      <CreatePollDialog
        open={pollDialogOpen}
        groupName={active?.name}
        busy={creatingPoll}
        onClose={() => setPollDialogOpen(false)}
        onCreate={async (payload) => {
          if (!active) return;
          setCreatingPoll(true);
          try {
            await api.post(`/conversations/${active._id}/polls`, {
              ...payload,
              clientMessageId: crypto.randomUUID(),
            });
            setPollDialogOpen(false);
            shouldScrollBottomRef.current = true;
            setNotice("Đã tạo bình chọn nhóm");
            await history(active._id);
            await refresh();
          } finally {
            setCreatingPoll(false);
          }
        }}
      />

      {/* Modal hẹn giờ gửi tin & nhắc hẹn */}
      <ScheduleMessageDialog
        key={scheduleDialogOpen ? `sched-${active?._id || ""}` : "sched-closed"}
        open={scheduleDialogOpen}
        conversationName={active?.name}
        initialText={text}
        busy={schedulingBusy}
        onClose={() => setScheduleDialogOpen(false)}
        onSchedule={async (payload) => {
          if (!active) return;
          setSchedulingBusy(true);
          try {
            await api.post(`/conversations/${active._id}/scheduled`, payload);
            setScheduleDialogOpen(false);
            if (text.trim() === payload.content) setText("");
            setNotice(
              payload.kind === "reminder"
                ? "Đã tạo nhắc hẹn"
                : "Đã đặt lịch gửi tin nhắn",
            );
            await loadSideAssets(active);
          } finally {
            setSchedulingBusy(false);
          }
        }}
      />

      {/* Modal kiểm tra quyền Micro/Camera TRƯỚC KHI bắt đầu cuộc gọi */}
      {callPreflight && (
        <CallPermissionModal
          conversation={callPreflight.conversation}
          callType={callPreflight.callType}
          isIncoming={callPreflight.isIncoming}
          callerName={callPreflight.callerName}
          onCancel={() => setCallPreflight(null)}
          onReady={({ stream, callType, micOn, camOn, noiseSuppression }) => {
            const targetConv = callPreflight.conversation;
            setCallPreflight(null);
            setActiveCall({
              conversation: targetConv,
              stream,
              callType,
              micOn,
              camOn,
              noiseSuppression,
            });
          }}
        />
      )}

      {/* Màn hình Cuộc gọi thoại/video kiểu Zalo */}
      {activeCall && (
        <CallModal
          conversation={activeCall.conversation}
          user={user}
          token={token}
          initialStream={activeCall.stream}
          initialCallType={activeCall.callType}
          initialMicOn={activeCall.micOn}
          initialCamOn={activeCall.camOn}
          initialNoiseSuppression={activeCall.noiseSuppression}
          onEnded={() => setActiveCall(null)}
          onSummaryPosted={async (_res, targetConvId) => {
            setNotice("AI đã tóm tắt chi tiết và gửi biên bản cuộc gọi vào nhóm");
            const cid = targetConvId || activeCall?.conversation?._id;
            if (cid && String(selectedConversation.current) === String(cid)) {
              shouldScrollBottomRef.current = true;
              await history(cid);
            }
            await refresh();
          }}
        />
      )}

      {/* Hệ thống thông báo Toast góc phải trượt vào → vụt biến mất */}
      <ToastStack />

      {/* Hiệu ứng Logo SwiftMsg xoay vòng VIP khi kết nối quá lâu */}
      <GlobalSlowLoader suppress={showReconnectOverlay} />
      {showReconnectOverlay && (
        <SwiftMsgLoader
          variant="overlay"
          label="Đang kết nối lại máy chủ…"
          sublabel="Đường truyền thời gian thực đang bị gián đoạn — hệ thống tự động khôi phục."
          onRetry={() => {
            socket.connect();
            refresh().catch(() => { });
          }}
        />
      )}

      {/* Lightbox xem ảnh lớn */}
      {imagePreview && (
        <div className="overlay zlightbox-overlay" onClick={() => setImagePreview(null)}>
          <div className="zlightbox-toolbar" onClick={(e) => e.stopPropagation()}>
            <a
              href={imagePreview}
              download="swiftmsg-image.png"
              className="zlightbox-btn"
              title="Tải ảnh về"
            >
              <Download size={18} />
              <span>Tải xuống</span>
            </a>
            <button
              type="button"
              className="zlightbox-btn"
              onClick={() => setImagePreview(null)}
            >
              <CloseIcon size={18} />
              <span>Đóng</span>
            </button>
          </div>
          <img
            className="lightbox"
            src={imagePreview}
            alt="Ảnh phóng lớn"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      {/* Dialog chọn hội thoại / thành viên / đề xuất người dùng */}
      {dialog && (
        <div
          className="overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDialog(null);
          }}
        >
          <section className="dialog zpicker-dialog">
            <header>
              <h2>{dialog.title}</h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Đóng"
                onClick={() => setDialog(null)}
              >
                <CloseIcon size={18} />
              </button>
            </header>
            {dialog.title === "Chọn người dùng" ? (
              <form
                className="zpicker-search-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  attempt(async () =>
                    setChoices(
                      await api.get("/users", { params: { q: searchTerm } }),
                    ),
                  );
                }}
              >
                <input
                  autoFocus
                  placeholder="Nhập tên hoặc số điện thoại (tối thiểu 2 ký tự)…"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
                <button type="submit" className="primary">
                  Tìm
                </button>
              </form>
            ) : (
              <div className="create-group-search">
                <Search size={15} />
                <input
                  placeholder="Lọc nhanh…"
                  value={dialogFilter}
                  onChange={(e) => setDialogFilter(e.target.value)}
                />
              </div>
            )}
            <div className="zpicker-list">
              {choices
                .filter((c) => {
                  if (!dialogFilter.trim()) return true;
                  const label = (c.name || c.displayName || "").toLowerCase();
                  return label.includes(dialogFilter.trim().toLowerCase());
                })
                .map((c) => {
                  const label = c.name || c.displayName || "";
                  const tone = getAvatarTone(c._id || label);
                  return (
                    <button
                      type="button"
                      className="zpicker-row"
                      key={c._id}
                      onClick={() =>
                        attempt(async () => {
                          await dialog.action(c);
                          setDialog(null);
                        })
                      }
                    >
                      <span
                        className="zpicker-avatar"
                        style={{ background: tone.bg, color: tone.fg }}
                      >
                        {c.type === "group" ? (
                          <UsersRound size={16} />
                        ) : (
                          getInitials(label)
                        )}
                      </span>
                      <span>{label}</span>
                    </button>
                  );
                })}
              {!choices.length && <p className="zinfo-empty">Chưa có kết quả.</p>}
            </div>
          </section>
        </div>
      )}

      {/* Thanh điều hướng bên trái chuẩn Google Chat + nhận diện SwiftMsg */}
      <nav className="navigation-rail zrail" aria-label="Điều hướng chính">
        <div className="zrail-brand" title="SwiftMsg">
          <SwiftMsgMark size={36} variant="sky" />
        </div>
        <button
          type="button"
          className="rail-avatar"
          title={`Tài khoản: ${user.displayName}`}
          onClick={() => navigate("profile")}
          aria-label="Tài khoản"
        >
          {user.avatarKey ? (
            <ProtectedImage
              key={user.avatarKey}
              path={"/users/" + user._id + "/avatar?v=" + user.avatarKey}
              token={token}
              alt={user.displayName}
            />
          ) : (
            <UserRound size={22} />
          )}
          <i title={socketConnected ? "Đang trực tuyến" : "Mất kết nối"} />
        </button>

        <button
          type="button"
          className={page === "chat" ? "rail-active" : ""}
          title="Tin nhắn"
          aria-label="Tin nhắn"
          onClick={() => navigate("chat")}
        >
          <MessageCircle size={25} />
          <span className="zrail-mobile-label">Tin nhắn</span>
          {totalUnreadAll > 0 && (
            <span className="rail-badge">
              {totalUnreadAll > 99 ? "99+" : totalUnreadAll}
            </span>
          )}
        </button>

        <button
          type="button"
          className="rail-friends-btn"
          title="Bạn bè & Tìm theo SĐT"
          aria-label={
            incomingFriendCount > 0
              ? `Lời mời và bạn bè (${incomingFriendCount} lời mời mới)`
              : "Lời mời và bạn bè"
          }
          onClick={() => setFriendsOpen(true)}
        >
          <UserPlus size={24} />
          <span className="zrail-mobile-label">Danh bạ</span>
          {incomingFriendCount > 0 && (
            <span className="rail-badge">
              {incomingFriendCount > 99 ? "99+" : incomingFriendCount}
            </span>
          )}
        </button>

        <div className="rail-bottom">
          <button
            type="button"
            title={
              themeMode === "dark"
                ? "Chuyển sang giao diện Sáng"
                : "Chuyển sang giao diện Tối (Dark Mode)"
            }
            aria-label="Đổi chế độ Sáng / Tối"
            onClick={handleToggleTheme}
          >
            {themeMode === "dark" ? <Sun size={22} /> : <Moon size={22} />}
            <span className="zrail-mobile-label">
              {themeMode === "dark" ? "Sáng" : "Tối"}
            </span>
          </button>
          <button
            type="button"
            className={page === "profile" ? "rail-active" : ""}
            title="Hồ sơ và cài đặt"
            aria-label="Hồ sơ và cài đặt"
            onClick={() => navigate("profile")}
          >
            <Settings size={24} />
            <span className="zrail-mobile-label">Cá nhân</span>
          </button>
        </div>
      </nav>

      {page === "profile" ? (
        <ProfilePage
          key={user._id}
          user={user}
          renderAvatar={
            user.avatarKey ? (
              <ProtectedImage
                key={user.avatarKey}
                path={"/users/" + user._id + "/avatar?v=" + user.avatarKey}
                token={token}
              />
            ) : null
          }
          onSave={async (data) => {
            setUser(await api.patch("/users/me", data));
          }}
          onAvatar={async (file) => {
            const body = new FormData();
            body.append("file", file);
            setUser(await api.post("/users/me/avatar", body));
          }}
          onPermission={() =>
            attempt(async () => {
              if ("Notification" in window) {
                const perm = await Notification.requestPermission();
                if (perm === "granted") {
                  setNotice("Đã bật quyền thông báo trên trình duyệt");
                } else {
                  setError("Trình duyệt đang chặn quyền thông báo");
                }
              }
            })
          }
          onLogout={() =>
            askText("Đăng xuất tài khoản", "", async () => {
              await api.delete("/auth/sessions/current");
              socket.disconnect();
              clearProtectedImageCache();
              setAccessToken(null);
              setToken(null);
              setUser(null);
            })
          }
        />
      ) : (
        <>
          <ConversationList
            items={items}
            activeId={active?._id}
            currentUserId={user._id}
            onlineUserIds={onlineUserIds}
            typingByConversation={typingByConversation}
            strangers={strangersTab}
            onFolderChange={setStrangersTab}
            query={query}
            onQueryChange={setQuery}
            unreadOnly={unreadOnly}
            onUnreadChange={setUnreadOnly}
            chatLabels={chatLabels}
            activeLabelId={activeLabelId}
            onLabelChange={setActiveLabelId}
            loading={listLoading}
            error={listError}
            onRetry={() => attempt(refresh)}
            onSelect={(c) => attempt(() => select(c))}
            onFindUser={() => setFriendsOpen(true)}
            onCreateGroup={() => setCreateGroupOpen(true)}
            onTogglePin={handleTogglePinConv}
            onToggleMute={handleToggleMuteConv}
            onMarkRead={handleMarkReadConv}
            renderAvatar={(c) =>
              c.type === "direct" && c.otherUser?.avatarKey ? (
                <ProtectedImage
                  path={
                    "/users/" +
                    c.otherUser._id +
                    "/avatar?v=" +
                    c.otherUser.avatarKey
                  }
                  token={token}
                />
              ) : c.type === "group" && c.avatarKey ? (
                <ProtectedImage
                  path={"/conversations/" + c._id + "/avatar?v=" + c.avatarKey}
                  token={token}
                />
              ) : null
            }
          />

          <main
            className="chat zchat"
            onDragOver={(e) => {
              if (active && e.dataTransfer?.types?.includes("Files")) {
                e.preventDefault();
                setIsDraggingFile(true);
              }
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) {
                setIsDraggingFile(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingFile(false);
              if (!active) return;
              const file = e.dataTransfer?.files?.[0];
              if (file) setPendingFile(file);
            }}
          >
            {/* Cảnh báo mất kết nối Socket */}
            {!socketConnected && (
              <div className="zoffline-banner" role="status">
                <WifiOff size={14} />
                <span>Mất kết nối máy chủ realtime — đang tự động kết nối lại…</span>
              </div>
            )}

            {!active ? (
              <div className="zwelcome">
                <div className="zwelcome-card">
                  <div className="zwelcome-logo-wrap">
                    <SwiftMsgLogo size={46} layout="horizontal" showTagline={true} />
                  </div>
                  <h1>Chào mừng, {user.displayName}!</h1>
                  <p>
                    Nhắn tin thời gian thực siêu tốc, truyền tải ảnh &amp; tài liệu
                    bảo mật, và cộng tác thông minh cùng <b>Trợ lý AI nhóm</b>.
                  </p>
                  <div className="zwelcome-highlights">
                    <div className="zwelcome-pill">
                      <MessageCircle size={18} />
                      <div>
                        <b>Nhắn tin hiện đại &amp; siêu tốc</b>
                        <small>Cảm xúc, trả lời, ghim tin &amp; trạng thái Đã xem</small>
                      </div>
                    </div>
                    <div className="zwelcome-pill">
                      <Sparkles size={18} />
                      <div>
                        <b>Trợ lý AI nhóm</b>
                        <small>Tóm tắt tin chưa đọc, tìm quyết định, hỏi tài liệu</small>
                      </div>
                    </div>
                    <div className="zwelcome-pill">
                      <FileText size={18} />
                      <div>
                        <b>Kho ảnh, tệp &amp; liên kết</b>
                        <small>Kéo thả, dán ảnh Ctrl+V &amp; tra cứu không dấu</small>
                      </div>
                    </div>
                  </div>
                  <div className="zwelcome-actions">
                    <button
                      type="button"
                      className="primary"
                      onClick={() => setFriendsOpen(true)}
                    >
                      <UserPlus size={16} />
                      Tìm bạn bằng SĐT
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreateGroupOpen(true)}
                    >
                      <UsersRound size={16} />
                      Tạo nhóm mới
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* Lớp phủ Kéo & Thả tệp kiểu Zalo */}
                {isDraggingFile && (
                  <div className="zdrop-overlay">
                    <div className="zdrop-box">
                      <Upload size={34} />
                      <strong>Thả tệp hoặc hình ảnh vào đây</strong>
                      <small>Sẽ gửi tới {active.name}</small>
                    </div>
                  </div>
                )}

                {/* Header khung chat */}
                <header className="zchat-header">
                  <div className="chat-heading">
                    <button
                      type="button"
                      className="icon-button zmobile-back-btn"
                      title="Quay lại danh sách"
                      aria-label="Quay lại danh sách"
                      onClick={() => {
                        setActive(null);
                        selectedConversation.current = null;
                        activeSnapshot.current = null;
                        setInfoOpen(false);
                        setAiPanelOpen(false);
                      }}
                    >
                      <ArrowLeft size={19} />
                    </button>
                    <span
                      className="avatar zchat-header-avatar"
                      style={{
                        background: getAvatarTone(active._id || active.name).bg,
                        color: getAvatarTone(active._id || active.name).fg,
                      }}
                    >
                      {active.type === "group" ? (
                        <UsersRound size={22} />
                      ) : (
                        getInitials(active.name)
                      )}
                      {active.type === "direct" && active.otherUser?.avatarKey ? (
                        <ProtectedImage
                          path={
                            "/users/" +
                            active.otherUser._id +
                            "/avatar?v=" +
                            active.otherUser.avatarKey
                          }
                          token={token}
                        />
                      ) : active.type === "group" && active.avatarKey ? (
                        <ProtectedImage
                          path={
                            "/conversations/" +
                            active._id +
                            "/avatar?v=" +
                            active.avatarKey
                          }
                          token={token}
                        />
                      ) : null}
                      {activeOtherOnline && <i className="zonline-dot" />}
                    </span>
                    <div className="zchat-title-block">
                      <h2 className="chat-title-wrap">
                        <span>{active.name}</span>
                        {active.type === "group" && active.aiEnabled && (
                          <span className="ai-badge" title="Nhóm tích hợp AI">
                            <Sparkles size={11} />
                            Nhóm AI
                          </span>
                        )}
                      </h2>
                      <small className="zchat-status-sub">
                        {activeTypingNames.length > 0 ? (
                          <span className="zchat-status-typing">
                            {activeTypingNames.slice(0, 2).join(", ")} đang soạn tin…
                          </span>
                        ) : active.stranger ? (
                          "Người lạ · Chưa kết bạn"
                        ) : active.type === "group" ? (
                          `${active.members.length} thành viên${activeGroupOnlineCount > 0
                            ? ` · ${activeGroupOnlineCount} đang hoạt động`
                            : ""
                          }`
                        ) : activeOtherOnline ? (
                          <span className="zchat-status-online">● Đang hoạt động</span>
                        ) : (
                          "Cuộc trò chuyện riêng"
                        )}
                      </small>
                    </div>
                  </div>

                  <div className="header-actions">
                    {chatSearch ? (
                      <form
                        className="header-search-bar"
                        onSubmit={(e) => attempt(() => submitHeaderSearch(e))}
                      >
                        <input
                          value={chatSearch.input}
                          onChange={(e) =>
                            setChatSearch((prev) =>
                              prev ? { ...prev, input: e.target.value } : prev,
                            )
                          }
                          placeholder="Tìm tin nhắn…"
                          aria-label="Nội dung tìm kiếm"
                          maxLength={100}
                        />
                        <span className="header-search-counter">
                          {chatSearch.results.length
                            ? `${chatSearch.index + 1}/${chatSearch.results.length}`
                            : "0/0"}
                        </span>
                        <button
                          type="button"
                          className="icon-button"
                          title="Kết quả trước (cũ hơn)"
                          aria-label="Kết quả trước"
                          disabled={chatSearch.results.length <= 1}
                          onClick={() => attempt(() => stepChatSearch(-1))}
                        >
                          <ChevronUp size={17} />
                        </button>
                        <button
                          type="button"
                          className="icon-button"
                          title="Kết quả tiếp theo (mới hơn)"
                          aria-label="Kết quả tiếp theo"
                          disabled={chatSearch.results.length <= 1}
                          onClick={() => attempt(() => stepChatSearch(1))}
                        >
                          <ChevronDown size={17} />
                        </button>
                        <button
                          type="button"
                          className="icon-button"
                          title="Mở danh sách kết quả tìm kiếm"
                          aria-label="Mở danh sách kết quả tìm kiếm"
                          onClick={() => setSearchOpen(true)}
                        >
                          <Search size={17} />
                        </button>
                        <button
                          type="button"
                          className="icon-button"
                          title="Đóng tìm kiếm"
                          aria-label="Đóng tìm kiếm"
                          onClick={() => setChatSearch(null)}
                        >
                          <CloseIcon size={16} />
                        </button>
                      </form>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="icon-button"
                          title="Gọi thoại"
                          aria-label="Gọi thoại"
                          disabled={Boolean(activeCall)}
                          onClick={() => requestCallForConversation(active, "audio")}
                        >
                          <Phone size={19} />
                        </button>
                        <button
                          type="button"
                          className="icon-button"
                          title="Gọi video"
                          aria-label="Gọi video"
                          disabled={Boolean(activeCall)}
                          onClick={() => requestCallForConversation(active, "video")}
                        >
                          <Video size={20} />
                        </button>
                        <span
                          className="zchat-header-divider"
                          aria-hidden="true"
                        />
                        <button
                          type="button"
                          className="icon-button"
                          title="Tìm tin nhắn trong hội thoại"
                          aria-label="Tìm trong hội thoại"
                          onClick={() => setSearchOpen(true)}
                        >
                          <Search size={20} />
                        </button>
                      </>
                    )}

                    {active.type === "group" && active.aiEnabled && (
                      <button
                        type="button"
                        className={`icon-button ${aiPanelOpen ? "is-active-ai" : ""}`}
                        title="Trợ lý AI nhóm"
                        aria-label="Trợ lý AI nhóm"
                        onClick={() => {
                          const next = !aiPanelOpen;
                          setAiPanelOpen(next);
                          if (next) setInfoOpen(false);
                        }}
                      >
                        <Sparkles size={20} />
                      </button>
                    )}

                    <button
                      type="button"
                      className={`icon-button ${infoOpen ? "is-active-ai" : ""}`}
                      title="Thông tin hội thoại"
                      aria-label="Thông tin hội thoại"
                      onClick={() => {
                        const next = !infoOpen;
                        setInfoOpen(next);
                        if (next) setAiPanelOpen(false);
                      }}
                    >
                      {infoOpen ? (
                        <PanelRightClose size={20} />
                      ) : (
                        <PanelRightOpen size={20} />
                      )}
                    </button>
                  </div>
                </header>

                {/* Banner cuộc gọi nhóm đang diễn ra */}
                {ongoingCallsByConv[active._id] &&
                  (!activeCall ||
                    String(activeCall.conversation._id) !== String(active._id)) && (
                    <div className="zongoing-call-banner">
                      <div className="zongoing-call-copy">
                        <span className="zcall-mini-dot" />
                        <span>
                          Cuộc gọi đang diễn ra (
                          {ongoingCallsByConv[active._id].participants?.length || 1}{" "}
                          người tham gia)
                        </span>
                      </div>
                      <button
                        type="button"
                        className="zongoing-join-btn"
                        disabled={Boolean(activeCall)}
                        onClick={() =>
                          requestCallForConversation(
                            active,
                            ongoingCallsByConv[active._id].callType || "audio",
                            { isIncoming: true },
                          )
                        }
                      >
                        <Phone size={14} />
                        Tham gia ngay
                      </button>
                    </div>
                  )}

                {/* Banner Người lạ kiểu Zalo */}
                {strangerBannerState && (
                  <div className="zstranger-banner">
                    <div className="zstranger-copy">
                      <ShieldAlert size={16} />
                      <span>{strangerBannerState.label}</span>
                    </div>
                    {strangerBannerState.kind === "none" && (
                      <button
                        type="button"
                        className="primary zstranger-btn"
                        onClick={() =>
                          handleStrangerFriendAction(active.otherUser._id)
                        }
                      >
                        <UserPlus size={14} />
                        Kết bạn
                      </button>
                    )}
                    {strangerBannerState.kind === "incoming" && (
                      <button
                        type="button"
                        className="primary zstranger-btn"
                        onClick={() =>
                          handleStrangerFriendAction(active.otherUser._id)
                        }
                      >
                        <Check size={14} />
                        Chấp nhận kết bạn
                      </button>
                    )}
                    {strangerBannerState.kind === "outgoing" && (
                      <span className="zstranger-sent-tag">Đã gửi lời mời</span>
                    )}
                  </div>
                )}

                {/* Thanh Ghim tin nhắn gọn gàng kiểu Zalo */}
                {pins.length > 0 && (
                  <div className="zpins-bar">
                    <div className="zpins-main">
                      <span className="zpins-icon">
                        <Pin size={15} />
                      </span>
                      <button
                        type="button"
                        className="zpins-latest"
                        onClick={() =>
                          attempt(() => goToMessage(pins[0].messageId._id))
                        }
                      >
                        <b>Tin nhắn đã ghim</b>
                        <span>
                          {pins[0].messageId.type === "attachment"
                            ? `[Tệp] ${pins[0].messageId.content}`
                            : pins[0].messageId.content}
                        </span>
                      </button>
                      <div className="zpins-controls">
                        {pins.length > 1 && (
                          <button
                            type="button"
                            className="zpins-more-btn"
                            onClick={() => setPinsExpanded((v) => !v)}
                          >
                            +{pins.length - 1} ghim
                            {pinsExpanded ? (
                              <ChevronUp size={14} />
                            ) : (
                              <ChevronDown size={14} />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          className="icon-button"
                          title="Bỏ ghim tin này"
                          aria-label="Bỏ ghim"
                          onClick={() =>
                            attempt(async () => {
                              await api.delete(
                                `/messages/${pins[0].messageId._id}/pin`,
                              );
                              setNotice("Đã bỏ ghim tin nhắn");
                              await history(active._id);
                            })
                          }
                        >
                          <CloseIcon size={14} />
                        </button>
                      </div>
                    </div>

                    {pinsExpanded && pins.length > 1 && (
                      <div className="zpins-dropdown">
                        {pins.map((p) => (
                          <div key={p._id} className="zpins-dropdown-item">
                            <button
                              type="button"
                              onClick={() => {
                                setPinsExpanded(false);
                                attempt(() => goToMessage(p.messageId._id));
                              }}
                            >
                              <Pin size={12} />
                              <span>
                                {p.messageId.type === "attachment"
                                  ? `[Tệp] ${p.messageId.content}`
                                  : p.messageId.content}
                              </span>
                            </button>
                            <button
                              type="button"
                              className="icon-button"
                              aria-label="Bỏ ghim"
                              onClick={() =>
                                attempt(async () => {
                                  await api.delete(
                                    `/messages/${p.messageId._id}/pin`,
                                  );
                                  setNotice("Đã bỏ ghim tin nhắn");
                                  await history(active._id);
                                })
                              }
                            >
                              <CloseIcon size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Vùng hiển thị tin nhắn (Zalo Feed) */}
                <div className="zfeed-wrap">
                  <div
                    className="feed zfeed"
                    ref={feedRef}
                    onScroll={handleFeedScroll}
                  >
                    {messages.length >= 50 && (
                      <button
                        type="button"
                        className="zload-older-btn"
                        onClick={() =>
                          attempt(async () => {
                            if (messages.length) {
                              const older = await api.get(
                                `/conversations/${active._id}/messages`,
                                { params: { before: messages[0].seq } },
                              );
                              if (!older.length) {
                                setNotice("Đã hiển thị toàn bộ lịch sử tin nhắn");
                              } else {
                                setMessages([...older, ...messages]);
                              }
                            }
                          })
                        }
                      >
                        Tải tin nhắn cũ hơn
                      </button>
                    )}

                    {conversationLoading && <ChatFeedSkeleton />}

                    {!conversationLoading && !combinedMessages.length && (
                      <div className="zfeed-empty-card">
                        <span
                          className="zfeed-empty-avatar"
                          style={{
                            background: getAvatarTone(active._id || active.name).bg,
                            color: getAvatarTone(active._id || active.name).fg,
                          }}
                        >
                          {active.type === "group" ? (
                            <UsersRound size={32} />
                          ) : (
                            getInitials(active.name)
                          )}
                        </span>
                        <strong>{active.name}</strong>
                        <p>
                          {active.type === "group"
                            ? "Nhóm đã sẵn sàng! Hãy gửi lời chào hoặc chia sẻ tài liệu đầu tiên."
                            : "Hãy gửi lời chào để bắt đầu cuộc trò chuyện."}
                        </p>
                      </div>
                    )}

                    {combinedMessages.map((m, index) => {
                      const prev = combinedMessages[index - 1];
                      const next = combinedMessages[index + 1];
                      const senderId = String(m.senderId?._id || m.senderId || "");
                      const isMine = senderId === String(user._id);

                      const prevDate = prev
                        ? new Date(prev.createdAt).toDateString()
                        : null;
                      const currDate = new Date(m.createdAt).toDateString();
                      const showDateDivider = !prev || prevDate !== currDate;

                      const prevSender = prev
                        ? String(prev.senderId?._id || prev.senderId || "")
                        : null;
                      const nextSender = next
                        ? String(next.senderId?._id || next.senderId || "")
                        : null;

                      const prevGapMs = prev
                        ? new Date(m.createdAt) - new Date(prev.createdAt)
                        : Infinity;
                      const nextGapMs = next
                        ? new Date(next.createdAt) - new Date(m.createdAt)
                        : Infinity;

                      const isFirstInGroup =
                        showDateDivider ||
                        prev?.type === "system" ||
                        prevSender !== senderId ||
                        prevGapMs > 5 * 60 * 1000;

                      const isLastInGroup =
                        !next ||
                        next.type === "system" ||
                        new Date(next.createdAt).toDateString() !== currDate ||
                        nextSender !== senderId ||
                        nextGapMs > 5 * 60 * 1000;

                      // Tính trạng thái tin nhắn cho tin cuối cùng do mình gửi
                      let statusLabel = null;
                      let seenUsers = [];
                      if (index === lastMineIndex && isMine) {
                        if (m._optimisticStatus === "sending") {
                          statusLabel = "sending";
                        } else if (!m._optimisticStatus) {
                          seenUsers = (active.members || [])
                            .filter(
                              (mem) =>
                                mem.userId &&
                                String(mem.userId._id) !== String(user._id) &&
                                (mem.lastReadSeq || 0) >= (m.seq || 1),
                            )
                            .map((mem) => mem.userId);
                          if (seenUsers.length > 0) {
                            statusLabel = "seen";
                          } else if (activeOtherOnline || activeGroupOnlineCount > 1) {
                            statusLabel = "delivered";
                          } else {
                            statusLabel = "sent";
                          }
                        }
                      }

                      return (
                        <div key={m._id} className="zmsg-slot">
                          {showDateDivider && (
                            <div className="zdate-divider">
                              <span>{formatDateDivider(m.createdAt)}</span>
                            </div>
                          )}
                          <MessageBubble
                            message={m}
                            isMine={isMine}
                            isGroup={active.type === "group"}
                            isFirstInGroup={isFirstInGroup}
                            isLastInGroup={isLastInGroup}
                            isHighlighted={highlightedId === m._id}
                            isPinned={pinnedIdSet.has(String(m._id))}
                            searchQuery={chatSearch?.query || ""}
                            token={token}
                            currentUserId={user._id}
                            mentionNames={groupMentionNames}
                            statusLabel={statusLabel}
                            seenUsers={seenUsers}
                            onReply={(msg) => setReply(msg)}
                            onEdit={async (msg, nextContent) => {
                              try {
                                const updated = await api.patch(
                                  `/messages/${msg._id}`,
                                  { content: nextContent },
                                );
                                setMessages((prev) =>
                                  prev.map((item) =>
                                    item._id === msg._id
                                      ? {
                                          ...item,
                                          content: updated.content,
                                          editedAt: updated.editedAt,
                                          editHistory: updated.editHistory,
                                        }
                                      : item,
                                  ),
                                );
                                setNotice("Đã chỉnh sửa tin nhắn");
                                await refresh();
                              } catch (err) {
                                setError(err.message);
                                throw err;
                              }
                            }}
                            onPin={(msg) =>
                              attempt(async () => {
                                await api.put(`/messages/${msg._id}/pin`);
                                setNotice("Đã ghim tin nhắn");
                                await history(active._id);
                              })
                            }
                            onForward={(msg) =>
                              attempt(async () => {
                                choose("Chuyển tiếp đến", items, async (c) => {
                                  await api.post(
                                    `/messages/${msg._id}/forwards`,
                                    {
                                      conversationId: c._id,
                                      clientMessageId: crypto.randomUUID(),
                                    },
                                  );
                                  setNotice(`Đã chuyển tiếp tới ${c.name}`);
                                });
                              })
                            }
                            onDownload={download}
                            onRecall={(msg) => setRecallTarget(msg)}
                            onReact={handleReact}
                            onRetry={retryFailedMessage}
                            onOpenImage={setImagePreview}
                            onJumpToMessage={(id) =>
                              attempt(() => goToMessage(id))
                            }
                            canManagePolls={Boolean(isOwner || isDeputy)}
                            onVotePoll={async (pollId, optionIds, messageId) => {
                              try {
                                const updatedPoll = await api.post(
                                  `/polls/${pollId}/votes`,
                                  { optionIds },
                                );
                                setMessages((prev) =>
                                  prev.map((item) =>
                                    item._id === messageId
                                      ? { ...item, pollId: updatedPoll }
                                      : item,
                                  ),
                                );
                              } catch (err) {
                                setError(err.message);
                              }
                            }}
                            onClosePoll={async (pollId, messageId) => {
                              try {
                                const closedPoll = await api.patch(
                                  `/polls/${pollId}/close`,
                                );
                                setMessages((prev) =>
                                  prev.map((item) =>
                                    item._id === messageId
                                      ? { ...item, pollId: closedPoll }
                                      : item,
                                  ),
                                );
                                setNotice("Đã đóng bình chọn");
                              } catch (err) {
                                setError(err.message);
                              }
                            }}
                          />
                        </div>
                      );
                    })}

                    {/* Chỉ báo đối phương đang soạn tin */}
                    {activeTypingNames.length > 0 && (
                      <div className="ztyping-indicator" role="status">
                        <span className="ztyping-dots">
                          <i />
                          <i />
                          <i />
                        </span>
                        <span>
                          {activeTypingNames.slice(0, 2).join(", ")} đang soạn tin…
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Nút cuộn nhanh xuống cuối */}
                  {showScrollBottom && (
                    <button
                      type="button"
                      className="zscroll-bottom-btn"
                      title="Xuống tin nhắn mới nhất"
                      aria-label="Xuống tin nhắn mới nhất"
                      onClick={scrollFeedToBottom}
                    >
                      <ArrowDown size={18} />
                    </button>
                  )}
                </div>

                {/* Thanh soạn tin nhắn kiểu Zalo PC */}
                <Composer
                  key={active._id}
                  active={active}
                  user={user}
                  token={token}
                  text={text}
                  onTextChange={setText}
                  reply={reply}
                  onClearReply={() => setReply(null)}
                  uploadState={uploadState}
                  onClearUploadState={() => setUploadState(null)}
                  onRetryUpload={uploadAttachment}
                  pendingFile={pendingFile}
                  onPendingFileChange={setPendingFile}
                  busy={busy}
                  aiThinking={aiThinking}
                  onSendText={sendText}
                  onSendLike={sendQuickLike}
                  onSendFile={uploadAttachment}
                  onSendVoice={uploadVoice}
                  onAskAi={askGroupAiInline}
                  onOpenPoll={() => setPollDialogOpen(true)}
                  onOpenSchedule={() => setScheduleDialogOpen(true)}
                  onTypingChange={(typing) => {
                    if (!active?._id) return;
                    socket.emit(typing ? "typing.start" : "typing.stop", {
                      conversationId: active._id,
                    });
                  }}
                />
              </>
            )}
          </main>

          {/* Lớp phủ mờ cho ngăn phải trên màn hình <= 1280px */}
          {hasRightPanel && (
            <div
              className="zdrawer-backdrop"
              aria-hidden="true"
              onClick={() => {
                setInfoOpen(false);
                setAiPanelOpen(false);
              }}
            />
          )}

          {/* Bảng Trợ lý AI nhóm */}
          {active?.type === "group" && active.aiEnabled && aiPanelOpen && (
            <GroupAiPanel
              group={active}
              onClose={() => setAiPanelOpen(false)}
              onJumpToMessage={(id) => attempt(() => goToMessage(id))}
            />
          )}

          {/* Bảng Thông tin Hội thoại bên phải (hỗ trợ cả 1-1 và Nhóm!) */}
          {active && infoOpen && (
            <ConversationInfoDrawer
              active={active}
              user={user}
              token={token}
              isOwner={isOwner}
              isDeputy={isDeputy}
              onlineUserIds={onlineUserIds}
              files={conversationFiles}
              links={conversationLinks}
              requests={requests}
              scheduledItems={scheduledItems}
              onOpenSchedule={() => setScheduleDialogOpen(true)}
              onCancelScheduled={(schedId) =>
                attempt(async () => {
                  await api.delete(`/scheduled/${schedId}`);
                  setNotice("Đã hủy lịch hẹn");
                  setScheduledItems((prev) =>
                    prev.filter((item) => item._id !== schedId),
                  );
                })
              }
              onClose={() => setInfoOpen(false)}
              onTogglePin={() => handleTogglePinConv(active)}
              onToggleMute={() => handleToggleMuteConv(active)}
              chatLabels={chatLabels}
              onToggleLabel={handleToggleConvLabel}
              onOpenAiPanel={() => {
                setAiPanelOpen(true);
                setInfoOpen(false);
              }}
              onSendFriendRequest={handleStrangerFriendAction}
              onFindPeople={() => attempt(async () => findPeople())}
              onReviewRequest={(reqId, status) =>
                attempt(async () => {
                  await api.patch(`/join-requests/${reqId}`, { status });
                  setNotice(
                    status === "approved"
                      ? "Đã duyệt thành viên vào nhóm"
                      : "Đã từ chối đề xuất thành viên",
                  );
                  const updated = (await refresh()).find(
                    (c) => c._id === active._id,
                  );
                  if (updated) await select(updated);
                })
              }
              onRenameGroup={() =>
                attempt(async () => {
                  askText("Đổi tên nhóm", active.name, async (name) => {
                    if (name) {
                      await api.patch(`/conversations/${active._id}`, { name });
                      setNotice(`Đã đổi tên nhóm thành "${name.trim()}"`);
                      const updated = (await refresh()).find(
                        (c) => c._id === active._id,
                      );
                      if (updated) await select(updated);
                    }
                  });
                })
              }
              onChangeGroupAvatar={(file) =>
                attempt(async () => {
                  const body = new FormData();
                  body.append("file", file);
                  await api.post(
                    "/conversations/" + active._id + "/avatar",
                    body,
                  );
                  setNotice("Đã cập nhật ảnh đại diện nhóm");
                  const updated = (await refresh()).find(
                    (c) => c._id === active._id,
                  );
                  if (updated) await select(updated);
                })
              }
              onTransferOwner={() =>
                attempt(async () => {
                  choose(
                    "Chọn trưởng nhóm mới",
                    active.members
                      .filter((m) => m.userId && m.userId._id !== user._id)
                      .map((m) => ({
                        ...m.userId,
                        name: m.userId.displayName,
                      })),
                    async (p) => {
                      await api.put(`/conversations/${active._id}/owner`, {
                        userId: p._id,
                      });
                      setNotice(`Đã ủy quyền Trưởng nhóm cho ${p.displayName}`);
                      const updated = (await refresh()).find(
                        (c) => c._id === active._id,
                      );
                      if (updated) await select(updated);
                    },
                  );
                })
              }
              onAssignOwnerDirect={(memberUser) =>
                setConfirmDialog({
                  title: "Ủy quyền Trưởng nhóm",
                  description: `Bạn có chắc muốn chuyển quyền Trưởng nhóm cho ${memberUser.displayName}? Bạn sẽ trở thành thành viên thường của nhóm.`,
                  confirmLabel: "Ủy quyền",
                  danger: false,
                  onConfirm: async () => {
                    await api.put(`/conversations/${active._id}/owner`, {
                      userId: memberUser._id,
                    });
                    setNotice(
                      `Đã ủy quyền Trưởng nhóm cho ${memberUser.displayName}`,
                    );
                    const updated = (await refresh()).find(
                      (c) => c._id === active._id,
                    );
                    if (updated) await select(updated);
                  },
                })
              }
              onSetDeputy={(memberUser) =>
                attempt(async () => {
                  await api.put(`/conversations/${active._id}/deputy`, {
                    userId: memberUser._id,
                  });
                  setNotice(
                    `Đã bổ nhiệm ${memberUser.displayName} làm Phó nhóm (được phép duyệt yêu cầu vào nhóm)`,
                  );
                  const updated = (await refresh()).find(
                    (c) => c._id === active._id,
                  );
                  if (updated) await select(updated);
                })
              }
              onRemoveDeputy={() =>
                attempt(async () => {
                  await api.delete(`/conversations/${active._id}/deputy`);
                  setNotice("Đã gỡ quyền Phó nhóm");
                  const updated = (await refresh()).find(
                    (c) => c._id === active._id,
                  );
                  if (updated) await select(updated);
                })
              }
              onKickMember={(memberUser) =>
                setConfirmDialog({
                  title: "Xóa thành viên khỏi nhóm",
                  description: `Bạn có chắc muốn xóa ${memberUser.displayName} khỏi nhóm "${active.name}"? Người này sẽ không thể tiếp tục xem hoặc gửi tin nhắn trong nhóm.`,
                  confirmLabel: "Xóa khỏi nhóm",
                  danger: true,
                  onConfirm: async () => {
                    await api.delete(
                      `/conversations/${active._id}/members/${memberUser._id}`,
                    );
                    setNotice(`Đã xóa ${memberUser.displayName} khỏi nhóm`);
                    const updated = (await refresh()).find(
                      (c) => c._id === active._id,
                    );
                    if (updated) await select(updated);
                  },
                })
              }
              onLeaveGroup={() =>
                attempt(async () => {
                  const leftName = active.name;
                  await api.delete(`/conversations/${active._id}/members/me`);
                  setNotice(`Đã rời khỏi nhóm "${leftName}"`);
                  setActive(null);
                  selectedConversation.current = null;
                  activeSnapshot.current = null;
                  await refresh();
                })
              }
              onDownloadFile={download}
              onOpenImage={setImagePreview}
            />
          )}
        </>
      )}
    </div>
  );
}
