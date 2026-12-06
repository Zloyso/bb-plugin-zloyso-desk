import { expect, test } from "vitest";
import { pickLastChat, type ChatCandidate } from "../ui/shared";

const chat = (id: string, patch: Partial<ChatCandidate> = {}): ChatCandidate => ({
  id,
  projectId: "p1",
  isHidden: false,
  isArchived: false,
  parentThreadId: null,
  updatedAt: 100,
  lastReadAt: null,
  ...patch,
});

test("берёт чат, который использовали позже всех", () => {
  const threads = [
    chat("a", { updatedAt: 300 }),
    chat("b", { updatedAt: 100, lastReadAt: 500 }),
    chat("c", { updatedAt: 200 }),
  ];
  expect(pickLastChat(threads, "p1", {})).toBe("b");
  expect(pickLastChat(threads, "p1", { c: 900 })).toBe("c");
});

test("игнорирует другие проекты, архив, скрытые и вложенные чаты", () => {
  const threads = [
    chat("other", { projectId: "p2", updatedAt: 999 }),
    chat("archived", { isArchived: true, updatedAt: 999 }),
    chat("hidden", { isHidden: true, updatedAt: 999 }),
    chat("child", { parentThreadId: "x", updatedAt: 999 }),
    chat("ok", { updatedAt: 1 }),
  ];
  expect(pickLastChat(threads, "p1", {})).toBe("ok");
});

test("нет чатов — null", () => {
  expect(pickLastChat([], "p1", {})).toBeNull();
  expect(pickLastChat([chat("a", { projectId: "p2" })], "p1", {})).toBeNull();
});
