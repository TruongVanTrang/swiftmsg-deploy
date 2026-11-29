import ConversationList from "../features/conversations/ConversationList";
import AuthPage from "../features/auth/AuthPage";
import FriendsDialog from "../features/friends/FriendsDialog";
import CreateGroupDialog from "../features/groups/CreateGroupDialog";
import MessageSearchDialog from "../features/messages/MessageSearchDialog";
import { highlightVietnamese } from "../features/messages/highlightVietnamese";
import GroupAiPanel from "../features/ai/GroupAiPanel";
import { useEffect, useState, useRef, useCallback } from "react";
import { api, setAccessToken, refreshSession } from "../shared/api";
import ProfilePage from "../features/users/ProfilePage";
import {
  MessageCircle,
  UserPlus,
  Settings,
  UserRound,
  UsersRound,
  Search,
  Send,
  Paperclip,
  FileText,
  Image as ImageIcon,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  Sparkles,
  ChevronUp,
  ChevronDown,
  X as CloseIcon,
} from "lucide-react";
import { socket } from "../shared/socket";
function ProtectedImage({ path, token, onOpen }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let cancelled = false,
      objectUrl;
    fetch((api.defaults.baseURL || "/api") + path, {
      headers: { Authorization: "Bearer " + token },
    })
      .then((r) => (r.ok ? r.blob() : Promise.reject()))
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (!cancelled) setUrl(objectUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path, token]);
  return url ? (
    <img
      className="protected-image"
      src={url}
      alt="Ảnh được chia sẻ"
      onClick={() => onOpen?.(url)}
    />
  ) : null;
}
function formatFileSize(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
function MessageImages({ messageId, token, onOpen }) {
  const [files, setFiles] = useState([]);
  useEffect(() => {
    let cancelled = false;
    api
      .get("/messages/" + messageId + "/attachments")
      .then((rows) => {
        if (!cancelled) setFiles(rows);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [messageId]);

  const openAttachment = async (f) => {
    try {
      const response = await fetch(
        (api.defaults.baseURL || "/api") + "/attachments/" + f._id + "/content",
        { headers: { Authorization: "Bearer " + token } },
      );
      if (!response.ok) return;
      const rawBlob = await response.blob();
      const typedBlob = new Blob([rawBlob], {
        type: f.mimeType || rawBlob.type || "application/octet-stream",
      });
      const url = URL.createObjectURL(typedBlob);
      const inlineSupported =
        f.mimeType === "application/pdf" ||
        f.mimeType?.startsWith("text/") ||
        f.mimeType === "application/json" ||
        f.mimeType?.startsWith("audio/") ||
        f.mimeType?.startsWith("video/");
      if (inlineSupported) {
        window.open(url, "_blank", "noopener,noreferrer");
      } else {
        const link = document.createElement("a");
        link.href = url;
        link.download = f.originalName || "file";
        link.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      // Bỏ qua nếu trình duyệt chặn mở tệp
    }
  };

  return files.map((f) =>
    ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(
      f.mimeType,
    ) ? (
      <ProtectedImage
        key={f._id}
        path={"/attachments/" + f._id + "/content"}
        token={token}
        onOpen={onOpen}
      />
    ) : (
      <button
        type="button"
        key={f._id}
        className="attachment-file-card"
        title={`Nhấn để mở ${f.originalName}`}
        onClick={() => openAttachment(f)}
      >
        <span className="attachment-file-icon">
          <FileText size={18} />
        </span>
        <span className="attachment-file-info">
          <b>{f.originalName}</b>
          <small>{formatFileSize(f.sizeBytes)}</small>
        </span>
      </button>
    ),
  );
}
export default function App() {
  const feedRef = useRef(null);
  const shouldScrollBottomRef = useRef(false);
  const selectedConversation = useRef(null);
  const currentPage = useRef("chat");
  const listRequest = useRef(0);
  const activeSnapshot = useRef(null);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [conversationLoading, setConversationLoading] = useState(false);
  const currentUserId = useRef(null);
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [incomingFriendCount, setIncomingFriendCount] = useState(0);
  const [recallTarget, setRecallTarget] = useState(null);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [chatSearch, setChatSearch] = useState(null);
  const [uploadState, setUploadState] = useState(null);
  const [highlightedId, setHighlightedId] = useState(null);
  const highlightTimerRef = useRef(null);
  const imageInputRef = useRef(null);
  const [infoOpen, setInfoOpen] = useState(true);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [textDialog, setTextDialog] = useState(null);
  const askText = (title, initial, submit) =>
    setTextDialog({ title, value: initial, submit });
  const [notice, setNotice] = useState("");
  const [groupFiles, setGroupFiles] = useState([]);

  const [unreadOnly, setUnreadOnly] = useState(false);
  const [imagePreview, setImagePreview] = useState(null);
  const [dialog, D] = useState(null),
    [choices, C] = useState([]),
    [searchTerm, ST] = useState("");
  const [user, U] = useState(null),
    [token, T] = useState(null),
    [loading, L] = useState(true),
    [error, E] = useState(""),
    [page, P] = useState("chat"),
    [items, I] = useState([]),
    [active, A] = useState(null),
    [messages, M] = useState([]),
    [tab, B] = useState(false),
    [text, X] = useState(""),
    [query, Q] = useState(""),
    [reply, Y] = useState(null),
    [pins, K] = useState([]),
    [requests, J] = useState([]),
    [busy, S] = useState(false);
  const isOwner = active?.members?.some(
    (m) => m.userId?._id === user?._id && m.role === "owner",
  );
  const choose = (title, rows, action) => {
    C(rows);
    D({ title, action });
  };
  const findPeople = () =>
    choose("Chọn người dùng", [], async (p) => {
      await api.post(`/conversations/${active._id}/join-requests`, {
        candidateId: p._id,
      });
      if (isOwner)
        J(await api.get(`/conversations/${active._id}/join-requests`));
      setNotice("Đã gửi đề xuất thêm thành viên");
    });
  const attempt = async (fn) => {
    E("");
    try {
      return await fn();
    } catch (e) {
      E(e.message);
    }
  };
  const signed = useCallback((data) => {
    if (currentUserId.current !== data.user._id) {
      A(null);
      selectedConversation.current = null;
      activeSnapshot.current = null;
      setListLoading(true);
      setListError("");
      M([]);
      I([]);
      B(false);
      P("chat");
      currentPage.current = "chat";
      setFriendsOpen(false);
      setNotice("");
    }
    currentUserId.current = data.user._id;
    U(data.user);
    T(data.accessToken);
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
        I(list);
        setListError("");
        setListLoading(false);
        const snapshot = activeSnapshot.current;
        if (snapshot) {
          const updated = list.find((c) => c._id === snapshot._id);
          if (updated) {
            if (updated.stranger !== snapshot.stranger) B(updated.stranger);
            activeSnapshot.current = updated;
            A(updated);
          } else {
            selectedConversation.current = null;
            activeSnapshot.current = null;
            A(null);
            M([]);
          }
        }
      }
      return list;
    } catch (error) {
      if (
        request === listRequest.current &&
        principal === currentUserId.current
      ) {
        setListError(error.message);
        setListLoading(false);
      }
      throw error;
    }
  }, []);
  const history = async (id) => {
    const [rows, pins] = await Promise.all([
      api.get("/conversations/" + id + "/messages"),
      api.get("/conversations/" + id + "/pins"),
    ]);
    if (selectedConversation.current !== id) return;
    M(rows);
    K(pins);
    if (!document.hidden && currentPage.current === "chat")
      await api.put("/conversations/" + id + "/read-position", {
        lastReadSeq: rows.at(-1)?.seq || 0,
      });
  };
  useEffect(() => {
    refreshSession()
      .then(signed)
      .catch(() => {})
      .finally(() => L(false));
  }, [signed]);
  useEffect(() => {
    if (!token) return;
    refresh().catch(() => {});
    socket.auth = { token };
    socket.connect();
    const timer = setInterval(
      () =>
        refreshSession()
          .then(signed)
          .catch(() => {
            U(null);
            T(null);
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
    if (!user) {
      currentUserId.current = null;
      return;
    }
    const reload = (message) =>
      attempt(async () => {
        await refresh();
        if (active && page === "chat" && !document.hidden)
          await history(active._id);
        if (
          message &&
          String(message.senderId) !== user._id &&
          user.settings?.notificationsEnabled &&
          (document.hidden ||
            page !== "chat" ||
            message.conversationId !== active?._id)
        ) {
          setNotice(message.content || "Bạn có tin nhắn mới");
          if (
            document.hidden &&
            "Notification" in window &&
            Notification.permission === "granted"
          )
            new Notification("Tin nhắn mới", {
              body: message.content || "Bạn có tin nhắn mới",
            });
        }
      });
    const refreshList = () => refresh().catch((e) => E(e.message));
    const connected = () => {
      if (active) socket.emit("conversation.join", active._id);
      reload();
    };
    const onFriendshipUpdated = () => {
      refreshList();
      if (!currentUserId.current) return;
      api
        .get("/friendships")
        .then((rows) => {
          setIncomingFriendCount(
            rows.filter(
              (f) =>
                f.status === "pending" &&
                String(f.requestedBy) !== String(currentUserId.current),
            ).length,
          );
        })
        .catch(() => {});
    };
    socket.on("message.created", reload);
    socket.on("message.updated", reload);
    socket.on("friendship.updated", onFriendshipUpdated);
    socket.on("conversation.updated", refreshList);
    socket.on("conversation.read", refreshList);
    socket.on("connect", connected);
    const visible = () => {
      if (!document.hidden && page === "chat") {
        reload();
        onFriendshipUpdated();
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
      socket.off("connect", connected);
    };
  }, [active, user, page, refresh]);
  const refreshFriendRequests = useCallback(async () => {
    const uid = currentUserId.current;
    if (!uid) return;
    try {
      const rows = await api.get("/friendships");
      const count = rows.filter(
        (f) => f.status === "pending" && String(f.requestedBy) !== String(uid),
      ).length;
      setIncomingFriendCount(count);
    } catch {
      // Bỏ qua lỗi mạng tạm thời khi cập nhật badge
    }
  }, []);
  useEffect(() => {
    if (!user?._id) return;
    currentUserId.current = user._id;
    let cancelled = false;
    api
      .get("/friendships")
      .then((rows) => {
        if (cancelled) return;
        setIncomingFriendCount(
          rows.filter(
            (f) =>
              f.status === "pending" &&
              String(f.requestedBy) !== String(user._id),
          ).length,
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user?._id]);
  useEffect(() => {
    if (!shouldScrollBottomRef.current || !messages.length) return;
    shouldScrollBottomRef.current = false;
    const scrollToBottom = () => {
      if (feedRef.current) {
        feedRef.current.scrollTop = feedRef.current.scrollHeight;
      }
    };
    requestAnimationFrame(scrollToBottom);
    const timer = setTimeout(scrollToBottom, 180);
    return () => clearTimeout(timer);
  }, [messages]);
  const goToMessage = async (id) => {
    const message = await api.get("/messages/" + id);
    M(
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
    setAiPanelOpen(false);
    A(c);
    Y(null);
    M([]);
    K([]);
    J([]);
    setGroupFiles([]);
    setConversationLoading(true);
    try {
      await history(c._id);
      if (selectedConversation.current !== c._id) return;
      socket.emit("conversation.join", c._id);
      const owner = c.members?.some(
        (m) => m.userId?._id === user._id && m.role === "owner",
      );
      const [files, requests] = await Promise.all([
        c.type === "group"
          ? api.get("/conversations/" + c._id + "/attachments")
          : [],
        owner ? api.get("/conversations/" + c._id + "/join-requests") : [],
      ]);
      if (selectedConversation.current === c._id) {
        setGroupFiles(files);
        J(requests);
      }
      await refresh();
    } finally {
      if (selectedConversation.current === c._id) setConversationLoading(false);
    }
  };
  const openChat = async (id) => {
    const conversation = await api.post("/conversations", {
      type: "direct",
      userId: id,
    });
    const target = await api.get("/conversations/" + conversation._id);
    P("chat");
    currentPage.current = "chat";
    Q("");
    setUnreadOnly(false);
    B(target.stranger);
    await select(target);
  };
  const navigate = (p) =>
    attempt(async () => {
      P(p);
      currentPage.current = p;
      Q("");
      if (p === "profile") U(await api.get("/users/me"));
      await refresh();
    });
  const send = () =>
    attempt(async () => {
      if (!text.trim() || busy) return;
      S(true);
      try {
        await api.post("/conversations/" + active._id + "/messages", {
          content: text,
          replyToId: reply?._id,
          clientMessageId: crypto.randomUUID(),
        });
        X("");
        Y(null);
        await history(active._id);
        await refresh();
        requestAnimationFrame(() => {
          if (feedRef.current)
            feedRef.current.scrollTop = feedRef.current.scrollHeight;
        });
      } finally {
        S(false);
      }
    });
  const uploadAttachment = async (file) => {
    if (!file || !active) return;
    const conversationId = active._id;
    S(true);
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
      S(false);
    }
  };
  const upload = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) uploadAttachment(file);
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
  if (loading) return <div className="center">Đang kết nối…</div>;
  if (!user) return <AuthPage onAuthenticated={signed} />;
  return (
    <div className="shell">
      {friendsOpen && (
        <FriendsDialog
          user={user}
          onClose={() => {
            setFriendsOpen(false);
            refreshFriendRequests();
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
                    await history(active._id);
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
      {createGroupOpen && (
        <CreateGroupDialog
          user={user}
          onClose={() => setCreateGroupOpen(false)}
          onOpenFriends={() => setFriendsOpen(true)}
          onCreated={async (created) => {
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
      {textDialog && (
        <div className="overlay">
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
              <p>Bạn có chắc muốn đăng xuất khỏi ChatWeb?</p>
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
      {notice && (
        <div className="notice" role="status">
          {notice}
          <button onClick={() => setNotice("")}>Đóng</button>
        </div>
      )}
      {imagePreview && (
        <div className="overlay" onClick={() => setImagePreview(null)}>
          <img className="lightbox" src={imagePreview} alt="Ảnh phóng lớn" />
          <button onClick={() => setImagePreview(null)}>Đóng</button>
        </div>
      )}
      {dialog && (
        <div className="overlay">
          <section className="dialog">
            <header>
              <h2>{dialog.title}</h2>
              <button onClick={() => D(null)}>Đóng</button>
            </header>
            {dialog.title === "Chọn người dùng" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  attempt(async () =>
                    C(await api.get("/users", { params: { q: searchTerm } })),
                  );
                }}
              >
                <input
                  placeholder="Tìm theo tên hoặc số điện thoại"
                  value={searchTerm}
                  onChange={(e) => ST(e.target.value)}
                />
                <button>Tìm</button>
              </form>
            )}
            {choices.map((c) => (
              <button
                key={c._id}
                onClick={() =>
                  attempt(async () => {
                    await dialog.action(c);
                    D(null);
                  })
                }
              >
                {c.name || c.displayName}
              </button>
            ))}
            {!choices.length && <p>Chưa có kết quả.</p>}
          </section>
        </div>
      )}
      <nav className="navigation-rail">
        <button
          className="rail-avatar"
          title="Tài khoản"
          onClick={() => navigate("profile")}
          aria-label="Tài khoản"
        >
          {user.avatarKey ? (
            <ProtectedImage
              key={user.avatarKey}
              path={"/users/" + user._id + "/avatar?v=" + user.avatarKey}
              token={token}
            />
          ) : (
            <UserRound size={22} />
          )}
          <i />
        </button>
        <button
          className={page === "chat" ? "rail-active" : ""}
          title="Tin nhắn"
          aria-label="Tin nhắn"
          onClick={() => navigate("chat")}
        >
          <MessageCircle size={26} />
          {items.reduce((sum, c) => sum + c.unreadCount, 0) > 0 && (
            <span className="rail-badge">
              {Math.min(
                99,
                items.reduce((sum, c) => sum + c.unreadCount, 0),
              )}
            </span>
          )}
        </button>
        <button
          className="rail-friends-btn"
          title="Lời mời và bạn bè"
          aria-label={
            incomingFriendCount > 0
              ? `Lời mời và bạn bè (${incomingFriendCount} lời mời mới)`
              : "Lời mời và bạn bè"
          }
          onClick={() => setFriendsOpen(true)}
        >
          <UserPlus size={25} />
          {incomingFriendCount > 0 && (
            <span className="rail-badge">
              {incomingFriendCount > 99 ? "99+" : incomingFriendCount}
            </span>
          )}
        </button>
        <div className="rail-bottom">
          <button
            className={page === "profile" ? "rail-active" : ""}
            title="Hồ sơ và cài đặt"
            aria-label="Hồ sơ và cài đặt"
            onClick={() => navigate("profile")}
          >
            <Settings size={25} />
          </button>
        </div>
      </nav>
      {error && (
        <div className="banner" role="alert">
          {error}
          <button onClick={() => E("")}>×</button>
        </div>
      )}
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
            U(await api.patch("/users/me", data));
          }}
          onAvatar={async (file) => {
            const body = new FormData();
            body.append("file", file);
            U(await api.post("/users/me/avatar", body));
          }}
          onPermission={() =>
            attempt(async () => {
              if ("Notification" in window)
                await Notification.requestPermission();
            })
          }
          onLogout={() =>
            askText("Đăng xuất tài khoản", "", async () => {
              await api.delete("/auth/sessions/current");
              socket.disconnect();
              setAccessToken(null);
              T(null);
              U(null);
            })
          }
        />
      ) : (
        <>
          <ConversationList
            items={items}
            activeId={active?._id}
            strangers={tab}
            onFolderChange={B}
            query={query}
            onQueryChange={Q}
            unreadOnly={unreadOnly}
            onUnreadChange={setUnreadOnly}
            loading={listLoading}
            error={listError}
            onRetry={() => attempt(refresh)}
            onSelect={(c) => attempt(() => select(c))}
            onFindUser={() => setFriendsOpen(true)}
            onCreateGroup={() => setCreateGroupOpen(true)}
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
          <main className="chat">
            {!active ? (
              <div className="center">
                <h2>Chào {user.displayName}</h2>
                <p>Chọn cuộc trò chuyện để bắt đầu.</p>
              </div>
            ) : (
              <>
                <header>
                  <div className="chat-heading">
                    <span className="avatar">
                      {active.type === "group" ? (
                        <UsersRound size={24} />
                      ) : (
                        active.name?.slice(0, 1)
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
                    </span>
                    <div>
                      <h2 className="chat-title-wrap">
                        <span>{active.name}</span>
                        {active.type === "group" && active.aiEnabled && (
                          <span className="ai-badge" title="Nhóm tích hợp AI">
                            <Sparkles size={12} />
                            Nhóm AI
                          </span>
                        )}
                      </h2>
                      <small>
                        {active.stranger
                          ? "Người lạ"
                          : active.type === "group"
                            ? `${active.members.length} thành viên`
                            : "Cuộc trò chuyện riêng"}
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
                      <button
                        className="icon-button"
                        title="Tìm trong hội thoại"
                        aria-label="Tìm trong hội thoại"
                        onClick={() => setSearchOpen(true)}
                      >
                        <Search size={21} />
                      </button>
                    )}
                    {active.type === "group" && active.aiEnabled && (
                      <button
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
                      className="icon-button"
                      title="Thông tin hội thoại"
                      aria-label="Thông tin hội thoại"
                      onClick={() => {
                        const next = !infoOpen;
                        setInfoOpen(next);
                        if (next) setAiPanelOpen(false);
                      }}
                    >
                      {infoOpen ? (
                        <PanelRightClose size={21} />
                      ) : (
                        <PanelRightOpen size={21} />
                      )}
                    </button>
                  </div>
                </header>
                {pins.length > 0 && (
                  <div className="pins">
                    <Pin size={16} />
                    {pins.map((p) => (
                      <span key={p._id}>
                        <button
                          onClick={() =>
                            attempt(() => goToMessage(p.messageId._id))
                          }
                        >
                          {p.messageId.content}
                        </button>
                        <button
                          aria-label="Bỏ ghim"
                          onClick={() =>
                            attempt(async () => {
                              await api.delete(
                                `/messages/${p.messageId._id}/pin`,
                              );
                              await history(active._id);
                            })
                          }
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="feed" ref={feedRef}>
                  <button
                    onClick={() =>
                      attempt(async () => {
                        if (messages.length) {
                          const older = await api.get(
                            `/conversations/${active._id}/messages`,
                            { params: { before: messages[0].seq } },
                          );
                          M([...older, ...messages]);
                        }
                      })
                    }
                  >
                    Tải tin cũ
                  </button>
                  {conversationLoading && (
                    <p className="empty" role="status">
                      Đang tải cuộc trò chuyện…
                    </p>
                  )}
                  {!conversationLoading && !messages.length && (
                    <p className="empty">Chưa có tin nhắn.</p>
                  )}
                  {messages.map((m) => (
                    <div
                      key={m._id}
                      id={"message-" + m._id}
                      className={`message ${String(m.senderId?._id || m.senderId) === user._id ? "mine" : ""} ${highlightedId === m._id ? "highlighted" : ""}`}
                    >
                      {m.forwardedFromId && <small>Chuyển tiếp</small>}
                      {!m.recalledAt && m.replyToId && (
                        <blockquote>
                          {m.replyToId.recalledAt
                            ? "Tin nhắn đã thu hồi"
                            : m.replyToId.content}
                        </blockquote>
                      )}
                      {(m.recalledAt || m.type !== "attachment") && (
                        <p>
                          {m.recalledAt
                            ? "Tin nhắn đã được thu hồi"
                            : chatSearch?.query
                              ? highlightVietnamese(m.content, chatSearch.query)
                              : m.content}
                        </p>
                      )}
                      {!m.recalledAt && m.type === "attachment" && (
                        <MessageImages
                          messageId={m._id}
                          token={token}
                          onOpen={setImagePreview}
                        />
                      )}
                      <small>
                        {new Date(m.createdAt).toLocaleTimeString("vi-VN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </small>
                      {!m.recalledAt && (
                        <div className="actions">
                          <button onClick={() => Y(m)}>Trả lời</button>
                          <button
                            onClick={() =>
                              attempt(async () => {
                                await api.put(`/messages/${m._id}/pin`);
                                await history(active._id);
                              })
                            }
                          >
                            Ghim
                          </button>
                          <button
                            onClick={() =>
                              attempt(async () => {
                                choose("Chuyển tiếp đến", items, async (c) => {
                                  await api.post(
                                    `/messages/${m._id}/forwards`,
                                    {
                                      conversationId: c._id,
                                      clientMessageId: crypto.randomUUID(),
                                    },
                                  );
                                });
                              })
                            }
                          >
                            Chuyển tiếp
                          </button>
                          {m.type === "attachment" && (
                            <button onClick={() => download(m)}>Tải tệp</button>
                          )}
                          {String(m.senderId?._id || m.senderId) ===
                            user._id && (
                            <button onClick={() => setRecallTarget(m)}>
                              Thu hồi
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <footer>
                  {uploadState && (
                    <div
                      className={`upload-status-bar ${uploadState.status === "error" ? "is-error" : ""}`}
                      role="status"
                    >
                      <div className="upload-status-meta">
                        <span className="upload-status-name">
                          {uploadState.status === "error"
                            ? `Lỗi tải "${uploadState.fileName}": ${uploadState.error}`
                            : `Đang tải "${uploadState.fileName}"… ${uploadState.percent}%`}
                        </span>
                        <div className="upload-status-actions">
                          {uploadState.status === "error" && (
                            <button
                              type="button"
                              className="upload-retry-btn"
                              onClick={() => uploadAttachment(uploadState.file)}
                            >
                              Thử lại
                            </button>
                          )}
                          <button
                            type="button"
                            className="icon-button"
                            aria-label="Đóng thông báo tải tệp"
                            onClick={() => setUploadState(null)}
                          >
                            <CloseIcon size={14} />
                          </button>
                        </div>
                      </div>
                      {uploadState.status === "uploading" && (
                        <div className="upload-progress-track">
                          <div
                            className="upload-progress-fill"
                            style={{ width: `${uploadState.percent}%` }}
                          />
                        </div>
                      )}
                    </div>
                  )}
                  {reply && (
                    <div className="pins">
                      Trả lời: {reply.content}
                      <button onClick={() => Y(null)}>×</button>
                    </div>
                  )}
                  <div className="composer-toolbar">
                    <button
                      className="icon-button"
                      title="Chọn ảnh"
                      aria-label="Chọn ảnh"
                      onClick={() => imageInputRef.current.click()}
                    >
                      <ImageIcon size={21} />
                    </button>
                    <input
                      ref={imageInputRef}
                      type="file"
                      hidden
                      accept="image/*"
                      onChange={upload}
                    />
                    <label className="icon-button" title="Đính kèm tệp">
                      <Paperclip size={21} />
                      <input
                        type="file"
                        hidden
                        onChange={upload}
                        disabled={busy}
                      />
                    </label>
                  </div>
                  <div className="composer">
                    <label className="file">
                      Tệp
                      <input type="file" onChange={upload} disabled={busy} />
                    </label>
                    <textarea
                      placeholder="Nhập tin nhắn…"
                      value={text}
                      onChange={(e) => X(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          send();
                        }
                      }}
                    />
                    <button className="primary" onClick={send} disabled={busy}>
                      {busy ? (
                        "Đang gửi…"
                      ) : (
                        <>
                          <Send size={17} />
                          Gửi
                        </>
                      )}
                    </button>
                  </div>
                </footer>
              </>
            )}
          </main>
          {active?.type === "group" && active.aiEnabled && aiPanelOpen && (
            <GroupAiPanel
              group={active}
              onClose={() => setAiPanelOpen(false)}
              onJumpToMessage={(id) => attempt(() => goToMessage(id))}
            />
          )}
          {active?.type === "group" && infoOpen && (
            <aside className="info">
              <div className="info-title">
                <h3>Thông tin nhóm</h3>
                <button
                  className="icon-button"
                  title="Đóng thông tin"
                  aria-label="Đóng thông tin"
                  onClick={() => setInfoOpen(false)}
                >
                  <CloseIcon size={18} />
                </button>
              </div>
              <div className="group-identity">
                <span className="group-avatar">
                  {active.avatarKey && (
                    <ProtectedImage
                      path={"/conversations/" + active._id + "/avatar"}
                      token={token}
                    />
                  )}
                  {!active.avatarKey && <UsersRound size={38} />}
                </span>
                <h2>{active.name}</h2>
                <small>
                  {active.members.length} thành viên
                  {active.aiEnabled ? " · Nhóm tích hợp AI" : " · Nhóm thường"}
                </small>
              </div>
              <h4>Thành viên nhóm ({active.members.length})</h4>{" "}
              {isOwner && (
                <label className="group-photo-button">
                  <ImageIcon size={16} />
                  Đổi ảnh nhóm
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) =>
                      attempt(async () => {
                        const body = new FormData();
                        body.append("file", e.target.files[0]);
                        await api.post(
                          "/conversations/" + active._id + "/avatar",
                          body,
                        );
                        await select(
                          (await refresh()).find((c) => c._id === active._id),
                        );
                      })
                    }
                  />
                </label>
              )}
              {active.members.map((m) => (
                <p key={m._id}>
                  {m.userId.displayName}
                  {m.role === "owner" ? " · Trưởng nhóm" : ""}
                </p>
              ))}
              <button
                onClick={() =>
                  attempt(async () => {
                    findPeople();
                  })
                }
              >
                Đề xuất thành viên
              </button>
              {requests.map((r) => (
                <article key={r._id}>
                  {r.candidateId.displayName}
                  {["approved", "rejected"].map((status) => (
                    <button
                      key={status}
                      onClick={() =>
                        attempt(async () => {
                          await api.patch(`/join-requests/${r._id}`, {
                            status,
                          });
                          await select(
                            (await refresh()).find((c) => c._id === active._id),
                          );
                        })
                      }
                    >
                      {status === "approved" ? "Duyệt" : "Từ chối"}
                    </button>
                  ))}
                </article>
              ))}
              {isOwner && (
                <button
                  onClick={() =>
                    attempt(async () => {
                      askText("Đổi tên nhóm", active.name, async (name) => {
                        if (name) {
                          await api.patch(`/conversations/${active._id}`, {
                            name,
                          });
                          await select(
                            (await refresh()).find((c) => c._id === active._id),
                          );
                        }
                      });
                    })
                  }
                >
                  Đổi tên
                </button>
              )}
              {isOwner && (
                <button
                  onClick={() =>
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
                          await select(
                            (await refresh()).find((c) => c._id === active._id),
                          );
                        },
                      );
                    })
                  }
                >
                  Chuyển trưởng nhóm
                </button>
              )}
              <button
                onClick={() =>
                  attempt(async () => {
                    await api.delete(`/conversations/${active._id}/members/me`);
                    A(null);
                    await refresh();
                  })
                }
              >
                Rời nhóm
              </button>
              <h3 className="section-title">Ảnh và tệp đã chia sẻ</h3>
              {groupFiles.map((f) => (
                <button
                  key={f._id}
                  onClick={() => download({ _id: f.messageId._id })}
                >
                  {f.originalName}
                </button>
              ))}
            </aside>
          )}
        </>
      )}
    </div>
  );
}
