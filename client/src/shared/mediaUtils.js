import {
  FileText,
  FileSpreadsheet,
  FileArchive,
  FileCode2,
  FileImage,
  File,
} from "lucide-react";

export const imageCache = new Map();
export const MAX_IMAGE_CACHE = 120;

export function clearProtectedImageCache() {
  for (const url of imageCache.values()) {
    URL.revokeObjectURL(url);
  }
  imageCache.clear();
}

export function formatFileSize(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isImageMime(mimeType = "") {
  return ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(
    mimeType,
  );
}

export function getFileMeta(originalName = "", mimeType = "") {
  const ext = originalName.includes(".")
    ? originalName.split(".").pop().toLowerCase()
    : "";
  if (
    isImageMime(mimeType) ||
    ["png", "jpg", "jpeg", "webp", "gif"].includes(ext)
  ) {
    return { label: "IMG", tone: "image", Icon: FileImage };
  }
  if (ext === "pdf" || mimeType === "application/pdf") {
    return { label: "PDF", tone: "pdf", Icon: FileText };
  }
  if (["doc", "docx"].includes(ext)) {
    return { label: "DOC", tone: "doc", Icon: FileText };
  }
  if (["xls", "xlsx", "csv"].includes(ext)) {
    return { label: "XLS", tone: "sheet", Icon: FileSpreadsheet };
  }
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) {
    return { label: "ZIP", tone: "archive", Icon: FileArchive };
  }
  if (
    ["js", "jsx", "ts", "tsx", "json", "html", "css", "py", "md"].includes(ext)
  ) {
    return {
      label: ext.toUpperCase().slice(0, 4),
      tone: "code",
      Icon: FileCode2,
    };
  }
  if (["txt", "log"].includes(ext)) {
    return { label: "TXT", tone: "text", Icon: FileText };
  }
  return {
    label: (ext || "FILE").toUpperCase().slice(0, 4),
    tone: "default",
    Icon: File,
  };
}

const AVATAR_COLORS = [
  { bg: "#dbeafe", fg: "#1d4ed8" },
  { bg: "#dcfce7", fg: "#15803d" },
  { bg: "#fef3c7", fg: "#b45309" },
  { bg: "#fae8ff", fg: "#a21caf" },
  { bg: "#ffe4e6", fg: "#be123c" },
  { bg: "#e0f2fe", fg: "#0369a1" },
  { bg: "#ede9fe", fg: "#6d28d9" },
];

export function getAvatarTone(seed = "") {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function getInitials(name = "") {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatDateDivider(dateValue) {
  const d = new Date(dateValue);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Hôm nay";
  if (d.toDateString() === yesterday.toDateString()) return "Hôm qua";
  const weekday = d.toLocaleDateString("vi-VN", { weekday: "short" });
  const dayStr = d.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  return `${weekday}, ${dayStr}`;
}
