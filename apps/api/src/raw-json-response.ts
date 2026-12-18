import { emptyDoc } from "@edgeever/shared";
import type { AppContext } from "./api-context";

/** A JSON fragment that is already serialized and safe to splice into a response. */
export class RawJson {
  constructor(readonly text: string) {}
}

const collectRawContainers = (value: unknown, containers: WeakSet<object>, seen = new WeakSet<object>()): boolean => {
  if (value instanceof RawJson) return true;
  if (!value || typeof value !== "object") return false;
  if (seen.has(value)) return containers.has(value);
  seen.add(value);
  let hasRaw = false;
  for (const item of Object.values(value)) {
    if (collectRawContainers(item, containers, seen)) hasRaw = true;
  }
  if (hasRaw) containers.add(value);
  return hasRaw;
};

const serializeWithRaw = (value: unknown, containers: WeakSet<object>, inArray = false): string | undefined => {
  if (value instanceof RawJson) return value.text;
  if (!value || typeof value !== "object" || !containers.has(value)) {
    const serialized = JSON.stringify(value);
    return serialized === undefined && inArray ? "null" : serialized;
  }

  if (Array.isArray(value)) {
    return `[${Array.from(value, (item) => serializeWithRaw(item, containers, true) ?? "null").join(",")}]`;
  }

  if (value && typeof value === "object") {
    const entries: string[] = [];
    for (const key of Object.keys(value)) {
      const serialized = serializeWithRaw((value as Record<string, unknown>)[key], containers);
      if (serialized !== undefined) entries.push(`${JSON.stringify(key)}:${serialized}`);
    }
    return `{${entries.join(",")}}`;
  }

  return JSON.stringify(value);
};

/** Serialize a payload while splicing RawJson fragments without parsing them. */
export const serializeJson = (value: unknown): string => {
  const containers = new WeakSet<object>();
  collectRawContainers(value, containers);
  return serializeWithRaw(value, containers) ?? "null";
};

const QUOTE = 34;
const BACKSLASH = 92;
const OPEN_BRACE = 123;
const CLOSE_BRACE = 125;
const OPEN_BRACKET = 91;
const CLOSE_BRACKET = 93;

/** Reject incomplete or concatenated outer containers without parsing a tree. */
// Character codes are compared inline on purpose: a helper call per character
// turned a 1.2 MB page into ~8 ms on the Worker, which cost more CPU than the
// JSON.parse this path removes. Keep the loop free of per-character calls.
const isSingleJsonContainer = (text: string): boolean => {
  const length = text.length;
  let depth = 0;
  let outerClose = 0;
  let inString = false;
  let escaped = false;
  let closed = false;

  for (let index = 0; index < length; index++) {
    const code = text.charCodeAt(index);
    if (closed) {
      if (code !== 32 && code !== 9 && code !== 10 && code !== 13) return false;
      continue;
    }
    if (inString) {
      if (escaped) escaped = false;
      else if (code === BACKSLASH) escaped = true;
      else if (code === QUOTE) inString = false;
      continue;
    }
    if (code === QUOTE) {
      inString = true;
      continue;
    }
    if (depth === 0) {
      if (code === 32 || code === 9 || code === 10 || code === 13) continue;
      if (code === OPEN_BRACE) outerClose = CLOSE_BRACE;
      else if (code === OPEN_BRACKET) outerClose = CLOSE_BRACKET;
      else return false;
      depth = 1;
      continue;
    }
    if (code === OPEN_BRACE || code === OPEN_BRACKET) {
      depth++;
      continue;
    }
    if (code === CLOSE_BRACE || code === CLOSE_BRACKET) {
      if (depth === 1 && code !== outerClose) return false;
      depth--;
      if (depth === 0) closed = true;
    }
  }

  return outerClose !== 0 && closed && !inString && depth === 0;
};

export const toRawJson = (text: string | null | undefined): RawJson => {
  if (text && isSingleJsonContainer(text)) {
    return new RawJson(text);
  }
  return new RawJson(JSON.stringify(emptyDoc()));
};

/** Wrap text that the database already proved to be a single JSON container. */
export const toRawJsonValidated = (text: string | null | undefined): RawJson =>
  text ? new RawJson(text) : new RawJson(JSON.stringify(emptyDoc()));

export const jsonResponse = (context: Pick<AppContext, "newResponse">, payload: unknown): Response =>
  context.newResponse(serializeJson(payload), {
    headers: { "content-type": "application/json" },
  });
