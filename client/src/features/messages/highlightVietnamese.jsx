function normalizeVietnamese(value) {
  return (value || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();
}

export function highlightVietnamese(text, rawQuery) {
  const query = normalizeVietnamese(rawQuery).trim();
  if (!text || !query) return text;

  let norm = "";
  const indexMap = [];
  for (let i = 0; i < text.length; i++) {
    const piece = normalizeVietnamese(text[i]);
    for (let j = 0; j < piece.length; j++) {
      norm += piece[j];
      indexMap.push(i);
    }
  }

  const parts = [];
  let cursor = 0;
  let searchFrom = 0;
  let matchIndex = norm.indexOf(query, searchFrom);

  while (matchIndex !== -1) {
    const startOrig = indexMap[matchIndex];
    const endOrig = indexMap[matchIndex + query.length - 1] + 1;
    if (startOrig > cursor) {
      parts.push(text.slice(cursor, startOrig));
    }
    parts.push(
      <mark key={`${startOrig}-${endOrig}`} className="search-mark">
        {text.slice(startOrig, endOrig)}
      </mark>,
    );
    cursor = endOrig;
    searchFrom = matchIndex + query.length;
    matchIndex = norm.indexOf(query, searchFrom);
  }

  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }
  return parts.length ? parts : text;
}
