import { describe, expect, test } from "bun:test";
import { normalizeSyncChanges } from "./sync-response.ts";

describe("normalizeSyncChanges", () => {
  test("reconstructs derived memo body fields omitted by meta responses", () => {
    const response = normalizeSyncChanges({
      changes: [{
        cursor: 1,
        entityType: "memo",
        entityId: "memo_1",
        operation: "upsert",
        notebook: null,
        memo: {
          id: "memo_1",
          contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "hello" }] }] },
        },
      }],
      cursor: 1,
      hasMore: false,
    });

    expect(response.changes[0].memo.contentMarkdown).toBe("hello");
    expect(response.changes[0].memo.contentText).toBe("hello");
  });
});

test("preserves each supplied field independently, including unpadded Markdown and empty strings", () => {
  const contentJson = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "derived" }] }] };
  for (const supplied of [{ contentMarkdown: "| a | b |\n| --- | --- |" }, { contentText: "stored text" }, { contentMarkdown: "" }, { contentText: "" }]) {
    const response = normalizeSyncChanges({ changes: [{ memo: { contentJson, ...supplied } }], cursor: 1, hasMore: false });
    const memo = response.changes[0].memo;
    for (const [field, value] of Object.entries(supplied)) expect(memo[field]).toBe(value);
    expect(typeof memo.contentMarkdown).toBe("string");
    expect(typeof memo.contentText).toBe("string");
  }
});
