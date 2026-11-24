import { useEffect, useState } from "react";
import {
  X,
  Search,
  UserRound,
  UserPlus,
  MessageCircle,
  UsersRound,
  Check,
  LoaderCircle,
} from "lucide-react";
import { api } from "../../shared/api";
import { socket } from "../../shared/socket";
export default function FriendsDialog({ user, onClose, onChat, renderAvatar }) {
  const [tab, setTab] = useState("lookup"),
    [phone, setPhone] = useState(""),
    [result, setResult] = useState(null),
    [relations, setRelations] = useState([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const load = () => api.get("/friendships").then(setRelations);
  useEffect(() => {
    let mounted = true;
    const refresh = () =>
      api
        .get("/friendships")
        .then((data) => {
          if (mounted) {
            setRelations(data);
            setResult(previous => {
              if (!previous || previous.relationshipStatus === 'self') return previous;
              const relation = data.find(item => item.userLowId._id === previous._id || item.userHighId._id === previous._id);
              const relationshipStatus = relation?.status === 'accepted' ? 'friends' : relation?.status === 'pending' ? (relation.requestedBy === user._id ? 'outgoing' : 'incoming') : 'none';
              return {...previous, friendshipId:relation?._id, relationshipStatus};
            });
          }
        })
        .catch((e) => {
          if (mounted) setError(e.message);
        });
    refresh();
    socket.on("friendship.updated", refresh);
    const escape = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", escape);
    return () => {
      mounted = false;
      socket.off("friendship.updated", refresh);
      document.removeEventListener("keydown", escape);
    };
  }, [onClose, user._id]);
  const run = async (fn) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const search = (e) => {
    e.preventDefault();
    run(async () => {
      setResult(null);
      setResult(await api.get("/users/phone-lookup", { params: { phone } }));
    });
  };
  const send = (id) =>
    run(async () => {
      await api.post("/friendships", { userId: id });
      await load();
      setNotice("Đã gửi lời mời kết bạn");
      if (result)
        setResult(await api.get("/users/phone-lookup", { params: { phone } }));
    });
  const transition = (id, status) =>
    run(async () => {
      await api.patch(`/friendships/${id}`, { status });
      await load();
      setNotice(
        status === "accepted"
          ? "Đã chấp nhận lời mời"
          : status === "rejected"
            ? "Đã từ chối lời mời"
            : "Đã hủy lời mời",
      );
      if (result)
        setResult(
          await api.get("/users/phone-lookup", {
            params: { phone: result.phone },
          }),
        );
    });
  const other = (f) =>
    f.userLowId._id === user._id ? f.userHighId : f.userLowId;
  const filtered = relations.filter((f) =>
    tab === "friends"
      ? f.status === "accepted"
      : f.status === "pending" &&
        (tab === "received"
          ? f.requestedBy !== user._id
          : f.requestedBy === user._id),
  );
  const avatar = (p) => (
    <div className="friend-avatar">
      {p.avatarKey ? renderAvatar(p) : <UserRound size={25} />}
    </div>
  );
  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="dialog friends-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="friends-title"
      >
        <header>
          <h2 id="friends-title">
            <UserPlus size={20} />
            Kết nối bạn bè
          </h2>
          <button className="icon-button" aria-label="Đóng" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        <div className="friends-tabs">
          {[
            ["lookup", "Tìm số điện thoại"],
            ["friends", "Bạn bè"],
            ["received", "Đã nhận"],
            ["sent", "Đã gửi"],
          ].map(([key, label]) => (
            <button
              key={key}
              className={tab === key ? "selected" : ""}
              onClick={() => {
                setTab(key);
                setError("");
                setNotice("");
              }}
            >
              {label}
              {key === "received" &&
                relations.filter(
                  (f) => f.status === "pending" && f.requestedBy !== user._id,
                ).length > 0 && (
                  <em>
                    {
                      relations.filter(
                        (f) =>
                          f.status === "pending" && f.requestedBy !== user._id,
                      ).length
                    }
                  </em>
                )}
            </button>
          ))}
        </div>
        {error && (
          <p className="error auth-alert" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="auth-success" role="status">
            {notice}
          </p>
        )}
        {tab === "lookup" ? (
          <div className="lookup-body">
            <p className="muted">
              Nhập số điện thoại để tìm và kết nối với người dùng ChatWeb.
            </p>
            <form onSubmit={search}>
              <label>
                Số điện thoại
                <div className="lookup-input">
                  <input
                    type="tel"
                    autoFocus
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      setResult(null);
                    }}
                    placeholder="Nhập số điện thoại"
                    required
                  />
                  <button className="primary" disabled={busy}>
                    {busy ? (
                      <LoaderCircle size={18} className="spin" />
                    ) : (
                      <Search size={18} />
                    )}
                    Tìm kiếm
                  </button>
                </div>
              </label>
            </form>
            {result && (
              <article className="lookup-result">
                {avatar(result)}
                <h3>{result.displayName}</h3>
                <p className="muted">{result.phone}</p>
                {result.relationshipStatus === "self" ? (
                  <span className="tag">Đây là tài khoản của bạn</span>
                ) : (
                  <>
                    <div className="friend-actions">
                      {result.relationshipStatus === "friends" ? (
                        <span className="friend-status">
                          <Check size={16} />
                          Đã là bạn bè
                        </span>
                      ) : result.relationshipStatus === "outgoing" ? (
                        <button
                          disabled={busy}
                          onClick={() =>
                            transition(result.friendshipId, "cancelled")
                          }
                        >
                          Hủy lời mời
                        </button>
                      ) : result.relationshipStatus === "incoming" ? (
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={() =>
                            transition(result.friendshipId, "accepted")
                          }
                        >
                          Chấp nhận kết bạn
                        </button>
                      ) : (
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={() => send(result._id)}
                        >
                          <UserPlus size={17} />
                          Kết bạn
                        </button>
                      )}
                      <button
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            await onChat(result._id);
                            onClose();
                          })
                        }
                      >
                        <MessageCircle size={17} />
                        Nhắn tin
                      </button>
                    </div>
                    {result.relationshipStatus === "incoming" && (
                      <button
                        className="ghost"
                        disabled={busy}
                        onClick={() =>
                          transition(result.friendshipId, "rejected")
                        }
                      >
                        Từ chối lời mời
                      </button>
                    )}
                  </>
                )}
              </article>
            )}
          </div>
        ) : (
          <div className="friend-list">
            {busy && <p role="status">Đang cập nhật…</p>}
            {!filtered.length && (
              <div className="friend-empty">
                <UsersRound size={36} />
                <p>
                  {tab === "friends"
                    ? "Bạn chưa có bạn bè."
                    : tab === "received"
                      ? "Chưa có lời mời kết bạn."
                      : "Chưa có lời mời đang chờ."}
                </p>
              </div>
            )}
            {filtered.map((f) => {
              const person = other(f);
              return (
                <article key={f._id}>
                  {avatar(person)}
                  <div>
                    <strong>{person.displayName}</strong>
                    <small>
                      {tab === "friends"
                        ? "Bạn bè"
                        : tab === "received"
                          ? "Muốn kết bạn với bạn"
                          : "Đang chờ phản hồi"}
                    </small>
                  </div>
                  <div className="friend-actions">
                    {tab === "friends" ? (
                      <button
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            await onChat(person._id);
                            onClose();
                          })
                        }
                      >
                        <MessageCircle size={17} />
                        Nhắn tin
                      </button>
                    ) : tab === "received" ? (
                      <>
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={() => transition(f._id, "accepted")}
                        >
                          Chấp nhận
                        </button>
                        <button
                          disabled={busy}
                          onClick={() => transition(f._id, "rejected")}
                        >
                          Từ chối
                        </button>
                      </>
                    ) : (
                      <button
                        disabled={busy}
                        onClick={() => transition(f._id, "cancelled")}
                      >
                        Hủy lời mời
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
