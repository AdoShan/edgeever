import { docToMarkdown, docToText, type SyncChangesResponse } from "@edgeever/shared";

export const normalizeSyncChanges = (response: SyncChangesResponse): SyncChangesResponse => ({
  ...response,
  changes: response.changes.map((change) => {
    if (!change.memo || (typeof change.memo.contentMarkdown === "string" && typeof change.memo.contentText === "string")) {
      return change;
    }
    return {
      ...change,
      memo: {
        ...change.memo,
        contentMarkdown: typeof change.memo.contentMarkdown === "string"
          ? change.memo.contentMarkdown : docToMarkdown(change.memo.contentJson),
        contentText: typeof change.memo.contentText === "string"
          ? change.memo.contentText : docToText(change.memo.contentJson),
      },
    };
  }),
});
