export interface RemoteNote {
  id: string;
  content: string;
  summary: string;
  updatedAt: string;
}

export function remoteNoteSummary(content: string): string {
  const firstLine = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) ?? "新建笔记";
  const plain = firstLine
    .replace(/^#{1,6}\s+/, "")
    .replace(/[*_`~>[\]()]/g, "")
    .trim() || "新建笔记";
  return Array.from(plain).slice(0, 60).join("");
}
