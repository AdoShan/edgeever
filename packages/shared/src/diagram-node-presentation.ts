import type { DiagramNodeShape } from "./diagram";

export const visualTextUnits = (label: string) => Array.from(label).reduce(
  // oxlint-disable-next-line no-control-regex -- tests for characters outside Latin-1
  (total, character) => total + (/[^\u0000-\u00ff]/.test(character) ? 1 : 0.55),
  0,
);

export const compactFlowchartNodeSize = (shape: DiagramNodeShape) => (
  shape === "decision"
    ? { width: 176, height: 80 }
    : shape === "terminator"
      ? { width: 140, height: 44 }
      : { width: 176, height: 56 }
);

const FLOWCHART_CHAR_WIDTH = 13;
const FLOWCHART_LINE_HEIGHT = 18;
const FLOWCHART_DECISION_TEXT_RATIO = 0.58;
const FLOWCHART_DECISION_VERTICAL_PADDING = 14;
const FLOWCHART_DECISION_MAX_WIDTH = 208;

const wrapFlowchartLabel = (label: string, capacity: number) => label.split("\n").flatMap((paragraph) => {
  const result: string[] = [];
  let line = "";
  const tokens = paragraph.match(/\s+|[A-Za-z0-9][A-Za-z0-9_.:/+-]*|./gu) ?? [];
  const appendCharacters = (token: string) => {
    for (const character of Array.from(token)) {
      if (line && visualTextUnits(line + character) > capacity) {
        result.push(line);
        line = "";
      }
      line += character;
    }
  };
  for (const token of tokens) {
    if (!line || visualTextUnits(line + token) <= capacity) {
      if (visualTextUnits(token) <= capacity) line += token;
      else appendCharacters(token);
    } else {
      result.push(line);
      line = "";
      if (visualTextUnits(token) <= capacity) line = token;
      else appendCharacters(token);
    }
  }
  result.push(line);
  return result;
});

// Shared by semantic creation and rendering so layout reserves space for every line.
export const flowchartNodePresentation = (shape: DiagramNodeShape, label: string) => {
  const base = compactFlowchartNodeSize(shape);
  const decision = shape === "decision";
  const terminator = shape === "terminator";
  if (decision) {
    let best: { width: number; height: number; lines: string[] } | null = null;
    for (let width = base.width; width <= FLOWCHART_DECISION_MAX_WIDTH; width += 16) {
      const capacity = Math.max(4, width * FLOWCHART_DECISION_TEXT_RATIO / FLOWCHART_CHAR_WIDTH);
      const lines = wrapFlowchartLabel(label, capacity);
      const textHeight = Math.max(lines.length, 1) * FLOWCHART_LINE_HEIGHT;
      const height = Math.max(
        base.height,
        Math.ceil((textHeight + FLOWCHART_DECISION_VERTICAL_PADDING) / (1 - FLOWCHART_DECISION_TEXT_RATIO)),
      );
      if (!best || height < best.height || (height === best.height && width < best.width)) {
        best = { width, height, lines };
      }
    }
    return { width: best!.width, height: best!.height, text: best!.lines.join("\n") };
  }
  const width = base.width;
  const padX = terminator ? 36 : 28;
  const capacity = Math.max(4, (width - padX) / FLOWCHART_CHAR_WIDTH);
  const lines = wrapFlowchartLabel(label, capacity);
  const textHeight = Math.max(lines.length, 1) * FLOWCHART_LINE_HEIGHT;
  const height = Math.max(base.height, textHeight + (terminator ? 18 : 24));
  return { width, height, text: lines.join("\n") };
};

