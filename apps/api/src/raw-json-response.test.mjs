import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { emptyDoc } from "@edgeever/shared";
import { RawJson, serializeJson, toRawJson, toRawJsonValidated } from "./raw-json-response.ts";
import { mapSyncMemoDetail, registerSyncRoutes } from "./sync-routes.ts";

const auth = { kind: "agent", actorType: "agent", actorId: "tok_sync", username: "tester", displayName: null, scopes: ["read:notebooks", "read:memos"], workspaceId: "ws_1", role: "member" };

describe("raw JSON response", () => {
  test("matches JSON.stringify byte-for-byte for ordinary values", () => {
    const value = { text: "quotes \" unicode 你好 newline\n", nested: [null, true, 3.5, undefined, { value: "x" }], omitted: undefined };
    expect(serializeJson(value)).toBe(JSON.stringify(value));
  });

  test("matches JSON.stringify byte-for-byte when no RawJson is present anywhere", () => {
    const value = { nested: [{ date: new Date(0), omitted: undefined, finite: 1.25, nonFinite: Infinity }], value: "plain" };
    expect(serializeJson(value)).toBe(JSON.stringify(value));
  });

  test("splices raw JSON and safely falls back for empty or corrupt bodies", () => {
    const raw = "  {\"text\":\"quotes \\\" and newline\\n\"}  ";
    expect(serializeJson({ memo: toRawJson(raw) })).toBe(`{\"memo\":${raw}}`);
    expect(JSON.parse(serializeJson({ memo: toRawJson("") })).memo).toEqual(emptyDoc());
    expect(JSON.parse(serializeJson({ memo: toRawJson("not json") })).memo).toEqual(emptyDoc());
    expect(JSON.parse(serializeJson({ memo: toRawJson("null") })).memo).toEqual(emptyDoc());
    expect(JSON.parse(serializeJson({ memo: toRawJson("{\"type\":\"doc\",\"content\":[") })).memo).toEqual(emptyDoc());
    expect(JSON.parse(serializeJson({ memo: toRawJson("[1,2") })).memo).toEqual(emptyDoc());
    for (const malformed of [
      '{"a":1}{"b":2}',
      '{"a":1}}',
      '{"a":1}]',
    ]) {
      const body = serializeJson({ memo: toRawJson(malformed) });
      expect(() => JSON.parse(body)).not.toThrow();
      expect(JSON.parse(body).memo).toEqual(emptyDoc());
    }
    expect(JSON.parse(serializeJson({ memo: toRawJson('{"a":{"b":1}}') })).memo).toEqual({ a: { b: 1 } });
    expect(JSON.parse(serializeJson({ memo: toRawJson('[1,[2]]') })).memo).toEqual([1, [2]]);
    // A trailing delimiter with non-JSON text before it still falls back, so
    // the complete response body remains parseable.
    expect(() => JSON.parse(serializeJson({ memo: toRawJson("garbage}") }))).not.toThrow();
    expect(toRawJson("[1,2]")).toBeInstanceOf(RawJson);
    expect(JSON.parse(serializeJson({ memos: [toRawJson("{\"type\":\"doc\"}")] })).memos).toEqual([{ type: "doc" }]);
  });

  test("wraps D1-validated JSON verbatim and uses the scanning fallback for invalid rows", () => {
    const text = '  {"memo":{"nested":[1,true]}}  ';
    expect(serializeJson({ memo: toRawJsonValidated(text) })).toBe(`{"memo":${text}}`);
    expect(JSON.parse(serializeJson({ memo: toRawJsonValidated("") })).memo).toEqual(emptyDoc());
    expect(JSON.parse(serializeJson({ memo: toRawJsonValidated(undefined) })).memo).toEqual(emptyDoc());

    const mapped = mapSyncMemoDetail({
      id: "memo_corrupt",
      notebook_id: "nb_inbox",
      title: "Corrupt",
      excerpt: "",
      tags_json: "[]",
      is_pinned: 0,
      is_archived: 0,
      is_deleted: 0,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
      deleted_at: null,
      revision: 1,
      content_json: '{"type":"doc",',
      content_json_valid: 0,
      content_markdown: "",
      content_text: "",
      content_hash: "hash",
      source_memo_ids: "[]",
      merge_source_count: 0,
      merged_into_memo_id: null,
      row_table_id: null,
      row_record_id: null,
    });
    const body = serializeJson({ memo: mapped });
    expect(() => JSON.parse(body)).not.toThrow();
    expect(JSON.parse(body).memo.contentJson).toEqual(emptyDoc());
  });

  test("changes and bootstrap preserve legacy memo values with object contentJson", async () => {
    const bodies = ["", "not json", JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "\"quoted\"\n你好" }] }] })];
    const changes = bodies.map((_, index) => ({ id: index + 1, entity_type: "memo", entity_id: `memo_${index + 1}`, operation: "upsert", server_cursor: 3, sync_identity: "created" }));
    const rows = bodies.map((content_json, index) => ({
      id: `memo_${index + 1}`,
      notebook_id: "nb_inbox",
      title: `Memo ${index + 1}`,
      excerpt: "",
      tags_json: "[]",
      is_pinned: 0,
      is_archived: 0,
      is_deleted: 0,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
      deleted_at: null,
      revision: 1,
      content_json,
      content_json_valid: index === 2 ? 1 : 0,
      content_markdown: `markdown-memo_${index + 1}`,
      content_text: `text-memo_${index + 1}`,
      content_hash: `hash-${index + 1}`,
      source_memo_ids: "[]",
      merge_source_count: 0,
      merged_into_memo_id: null,
    }));
    const legacyContent = (text) => { try { const value = JSON.parse(text); return value && typeof value === "object" ? value : emptyDoc(); } catch { return emptyDoc(); } };
    const database = { prepare: (sql) => ({ bind: () => ({
      all: async () => {
        if (sql.includes("WITH workspace_state")) return { results: changes };
        if (sql.includes("AS content_bytes")) return { results: rows.map((row) => ({ id: row.id, memo_id: row.id, content_bytes: row.content_json.length })) };
        if (sql.includes("FROM notebooks n")) return { results: [] };
        if (sql.includes("FROM memos m")) return { results: rows };
        return { results: [] };
      },
      first: async () => sql.includes("COUNT(*)") ? { count: rows.length } : sql.includes("sync_identity") ? { cursor: 3, sync_identity: "created" } : null,
    }) }) };
    const app = new Hono();
    app.use("/api/v1/*", async (context, next) => { context.set("auth", auth); await next(); });
    registerSyncRoutes(app, {
      clampNumber: (value, min, max) => Math.min(Math.max(value, min), max),
    });
    const response = await app.request("/api/v1/sync/changes?cursor=0&limit=10", {}, { storage: { db: database, resources: {} } });
    expect(response.headers.get("content-type")).toBe("application/json");
    const actual = await response.json();
    expect(actual).toMatchObject({ changes: changes.map((change, index) => ({ cursor: change.id, entityType: "memo", entityId: change.entity_id, operation: "upsert", notebook: null, memo: { id: rows[index].id, title: rows[index].title, contentJson: legacyContent(rows[index].content_json), contentMarkdown: `markdown-${rows[index].id}`, contentText: `text-${rows[index].id}` } })), cursor: 3, hasMore: false, serverCursor: 3, syncIdentity: "created" });
    expect(actual.changes.every((change) => change.memo.contentJson && typeof change.memo.contentJson === "object" && !Array.isArray(change.memo.contentJson))).toBe(true);
    expect(actual.changes[0].memo).toMatchObject({ contentMarkdown: "markdown-memo_1", contentText: "text-memo_1" });
    const bootstrap = await app.request("/api/v1/sync/bootstrap?limit=10", {}, { storage: { db: database, resources: {} } });
    const bootstrapBody = await bootstrap.json();
    expect(bootstrapBody.memos.map((memo) => memo.contentJson)).toEqual(rows.map((row) => legacyContent(row.content_json)));
    expect(bootstrapBody.memos[0]).toMatchObject({ contentMarkdown: "markdown-memo_1", contentText: "text-memo_1" });
  });
});
