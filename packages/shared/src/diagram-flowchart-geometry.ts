import type { DiagramNodeShape } from "./diagram";

export type FlowchartDirection = "top-to-bottom" | "left-to-right";
export type FlowchartPortName = "top" | "right" | "bottom" | "left";
export type FlowchartBox = { x: number; y: number; width: number; height: number };
export type FlowchartTerminal = { side: FlowchartPortName; offset: number };
export type FlowchartContextNode = FlowchartBox & { id: string; shape?: DiagramNodeShape };
export type FlowchartContextEdge = { id: string; source: string; target: string };
export type FlowchartEdgeTerminals = {
  source: FlowchartTerminal;
  target: FlowchartTerminal;
};

const NEAR_ALIGNMENT = 24;
const SAME_RANK_TOLERANCE = 40;
const FLOWCHART_EDGE_PADDING = 8;

export const FLOWCHART_EDGE_ROUTER = {
  name: "manhattan" as const,
  args: { padding: FLOWCHART_EDGE_PADDING, step: 8, excludeEnds: true },
};

export const flowchartEdgePorts = (
  source: FlowchartBox,
  target: FlowchartBox,
): { source: FlowchartPortName; target: FlowchartPortName } => {
  const sourceCenter = { x: source.x + source.width / 2, y: source.y + source.height / 2 };
  const targetCenter = { x: target.x + target.width / 2, y: target.y + target.height / 2 };
  const dx = targetCenter.x - sourceCenter.x;
  const dy = targetCenter.y - sourceCenter.y;
  if (dy < -source.height) return { source: "left", target: "left" };
  if (dx < -source.width) return { source: "top", target: "top" };
  if (Math.abs(dy) >= Math.abs(dx)) {
    return dy >= 0
      ? { source: "bottom", target: "top" }
      : { source: "top", target: "bottom" };
  }
  return dx >= 0
    ? { source: "right", target: "left" }
    : { source: "left", target: "right" };
};

export const flowchartEdgeIsStraight = (source: FlowchartBox, target: FlowchartBox) => {
  const dx = (target.x + target.width / 2) - (source.x + source.width / 2);
  const dy = (target.y + target.height / 2) - (source.y + source.height / 2);
  if (dy < -source.height || dx < -source.width) return false;
  return (Math.abs(dx) <= 1 && Math.abs(dy) > 8) || (Math.abs(dy) <= 1 && Math.abs(dx) > 8);
};

export const flowchartTerminalAnchor = ({ side, offset }: FlowchartTerminal) => {
  const normalized = offset === 0 ? 0 : offset;
  return {
    name: side,
    args: side === "left" || side === "right" ? { dy: normalized } : { dx: normalized },
  };
};

const center = (box: FlowchartBox) => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
});

const inferDirection = (
  nodes: FlowchartContextNode[],
  edges: FlowchartContextEdge[],
): FlowchartDirection => {
  if (nodes.length < 2) return "top-to-bottom";
  const nodeById = new Map(nodes.map((item) => [item.id, item]));
  let dx = 0;
  let dy = 0;
  for (const edge of edges) {
    const source = nodeById.get(edge.source);
    const target = nodeById.get(edge.target);
    if (!source || !target) continue;
    const sourceCenter = center(source);
    const targetCenter = center(target);
    dx += targetCenter.x - sourceCenter.x;
    dy += targetCenter.y - sourceCenter.y;
  }
  if (Math.max(dx, dy) > 0) return dx > dy ? "left-to-right" : "top-to-bottom";
  const distinct = (axis: "x" | "y") => {
    const values = nodes.map((item) => Math.round(center(item)[axis] / 16) * 16).sort((left, right) => left - right);
    return values.filter((value, index) => index === 0 || value !== values[index - 1]).length;
  };
  const uniqueX = distinct("x");
  const uniqueY = distinct("y");
  if (uniqueX !== uniqueY) return uniqueX < uniqueY ? "left-to-right" : "top-to-bottom";
  const width = Math.max(...nodes.map((item) => item.x + item.width)) - Math.min(...nodes.map((item) => item.x));
  const height = Math.max(...nodes.map((item) => item.y + item.height)) - Math.min(...nodes.map((item) => item.y));
  return width > height ? "left-to-right" : "top-to-bottom";
};

const isHorizontalSide = (side: FlowchartPortName) => side === "left" || side === "right";

const oppositeCoordinate = (node: FlowchartBox, side: FlowchartPortName) => {
  const point = center(node);
  return isHorizontalSide(side) ? point.y : point.x;
};

const addTerminals = (
  terminals: Map<string, FlowchartEdgeTerminals>,
  edgeId: string,
  source: FlowchartTerminal,
  target: FlowchartTerminal,
) => {
  terminals.set(edgeId, { source, target });
};

const inferDecisionBranches = (
  nodes: FlowchartContextNode[],
  edges: FlowchartContextEdge[],
  direction: FlowchartDirection,
  terminals: Map<string, FlowchartEdgeTerminals>,
) => {
  const nodeById = new Map(nodes.map((item) => [item.id, item]));
  const outgoing = new Map<string, FlowchartContextEdge[]>();
  for (const edge of edges) {
    const list = outgoing.get(edge.source) ?? [];
    list.push(edge);
    outgoing.set(edge.source, list);
  }
  const horizontal = direction === "left-to-right";
  for (const [sourceId, sourceEdges] of outgoing) {
    const source = nodeById.get(sourceId);
    if (!source || source.shape !== "decision") continue;
    const sourceCenter = center(source);
    const forward = sourceEdges.flatMap((edge) => {
      const target = nodeById.get(edge.target);
      if (!target) return [];
      const targetCenter = center(target);
      if ((horizontal ? targetCenter.x : targetCenter.y) <= (horizontal ? sourceCenter.x : sourceCenter.y) + 8) return [];
      return [{ edge, target }];
    }).sort((left, right) => (
      (horizontal ? center(left.target).x : center(left.target).y)
      - (horizontal ? center(right.target).x : center(right.target).y)
      || left.edge.id.localeCompare(right.edge.id)
    ));
    const rankGroups: typeof forward[] = [];
    for (const item of forward) {
      const coordinate = horizontal ? center(item.target).x : center(item.target).y;
      const group = rankGroups.at(-1);
      const prior = group?.at(-1);
      const priorCoordinate = prior && (horizontal ? center(prior.target).x : center(prior.target).y);
      if (!group || priorCoordinate === undefined || Math.abs(coordinate - priorCoordinate) > SAME_RANK_TOLERANCE) {
        rankGroups.push([item]);
      } else {
        group.push(item);
      }
    }
    for (const group of rankGroups) {
      if (group.length < 2) continue;
      const siblings = [...group].sort((left, right) => (
        (horizontal ? center(left.target).y : center(left.target).x)
        - (horizontal ? center(right.target).y : center(right.target).x)
        || left.edge.id.localeCompare(right.edge.id)
      ));
      siblings.forEach(({ edge }, index) => {
        const first = index === 0;
        const last = index === siblings.length - 1;
        const sourceSide: FlowchartPortName = horizontal
          ? first ? "top" : last ? "bottom" : "right"
          : first ? "left" : last ? "right" : "bottom";
        addTerminals(
          terminals,
          edge.id,
          { side: sourceSide, offset: 0 },
          { side: horizontal ? "left" : "top", offset: 0 },
        );
      });
    }
  }
};

const spreadSharedFaces = (
  nodes: FlowchartContextNode[],
  edges: FlowchartContextEdge[],
  terminals: Map<string, FlowchartEdgeTerminals>,
) => {
  const nodeById = new Map(nodes.map((item) => [item.id, item]));
  const edgeById = new Map(edges.map((edge) => [edge.id, edge]));
  const faces = new Map<string, Array<{ edgeId: string; end: "source" | "target"; opposite: number }>>();
  for (const [edgeId, terminal] of terminals) {
    const edge = edgeById.get(edgeId);
    if (!edge) continue;
    for (const end of ["source", "target"] as const) {
      const selected = terminal[end];
      const nodeId = end === "source" ? edge.source : edge.target;
      const node = nodeId ? nodeById.get(nodeId) : undefined;
      if (!node) continue;
      const key = `${node.id}:${selected.side}`;
      const face = faces.get(key) ?? [];
      face.push({ edgeId, end, opposite: oppositeCoordinate(node, selected.side) });
      faces.set(key, face);
    }
  }
  for (const [key, face] of faces) {
    if (face.length < 2) continue;
    const separator = key.lastIndexOf(":");
    const node = nodeById.get(key.slice(0, separator));
    const side = key.slice(separator + 1) as FlowchartPortName;
    if (!node) continue;
    const length = isHorizontalSide(side) ? node.height : node.width;
    const span = Math.min(Math.max(0, length - 28), (face.length - 1) * 16);
    face.sort((left, right) => left.opposite - right.opposite || left.edgeId.localeCompare(right.edgeId));
    face.forEach(({ edgeId, end }, index) => {
      const terminal = terminals.get(edgeId);
      if (terminal) terminal[end].offset = Math.round(-span / 2 + span * index / (face.length - 1));
    });
  }
};

const alignNearCollinearPorts = (
  nodes: FlowchartContextNode[],
  edges: FlowchartContextEdge[],
  terminals: Map<string, FlowchartEdgeTerminals>,
) => {
  const nodeById = new Map(nodes.map((item) => [item.id, item]));
  const faceCounts = new Map<string, number>();
  for (const edge of edges) {
    const terminal = terminals.get(edge.id);
    if (!terminal) continue;
    for (const [nodeId, selected] of [[edge.source, terminal.source], [edge.target, terminal.target]] as const) {
      const key = `${nodeId}:${selected.side}`;
      faceCounts.set(key, (faceCounts.get(key) ?? 0) + 1);
    }
  }
  for (const edge of edges) {
    const terminal = terminals.get(edge.id);
    const source = nodeById.get(edge.source);
    const target = nodeById.get(edge.target);
    if (!terminal || !source || !target) continue;
    if (
      faceCounts.get(`${edge.source}:${terminal.source.side}`) !== 1
      || faceCounts.get(`${edge.target}:${terminal.target.side}`) !== 1
    ) continue;
    const pair = `${terminal.source.side}:${terminal.target.side}`;
    const vertical = pair === "bottom:top" || pair === "top:bottom";
    const horizontal = pair === "right:left" || pair === "left:right";
    if (!vertical && !horizontal) continue;
    const sourceCenter = center(source);
    const targetCenter = center(target);
    const delta = vertical ? targetCenter.x - sourceCenter.x : targetCenter.y - sourceCenter.y;
    if (Math.abs(delta) > NEAR_ALIGNMENT) continue;
    const at = vertical ? sourceCenter.y : sourceCenter.x;
    const elsewhere = vertical ? targetCenter.y : targetCenter.x;
    if (vertical && (
      (terminal.source.side === "bottom" && elsewhere <= at)
      || (terminal.source.side === "top" && elsewhere >= at)
    )) continue;
    if (horizontal && (
      (terminal.source.side === "right" && elsewhere <= at)
      || (terminal.source.side === "left" && elsewhere >= at)
    )) continue;
    terminal.source.offset = Math.ceil(delta / 2);
    terminal.target.offset = -Math.floor(delta / 2);
  }
};

/** Infer quickly varied terminals from the graph, while preserving loop and chain rules. */
export const flowchartEdgeTerminals = (
  nodes: FlowchartContextNode[],
  edges: FlowchartContextEdge[],
  direction: FlowchartDirection = inferDirection(nodes, edges),
): Map<string, FlowchartEdgeTerminals> => {
  const terminals = new Map<string, FlowchartEdgeTerminals>();
  const nodeById = new Map(nodes.map((item) => [item.id, item]));
  for (const edge of edges) {
    const source = nodeById.get(edge.source);
    const target = nodeById.get(edge.target);
    if (!source || !target) continue;
    const ports = flowchartEdgePorts(source, target);
    addTerminals(
      terminals,
      edge.id,
      { side: ports.source, offset: 0 },
      { side: ports.target, offset: 0 },
    );
  }
  inferDecisionBranches(nodes, edges, direction, terminals);
  spreadSharedFaces(nodes, edges, terminals);
  alignNearCollinearPorts(nodes, edges, terminals);
  return terminals;
};

const terminalPoint = (box: FlowchartBox, terminal: FlowchartTerminal) => {
  const point = center(box);
  if (terminal.side === "top") return { x: point.x + terminal.offset, y: box.y };
  if (terminal.side === "bottom") return { x: point.x + terminal.offset, y: box.y + box.height };
  if (terminal.side === "left") return { x: box.x, y: point.y + terminal.offset };
  return { x: box.x + box.width, y: point.y + terminal.offset };
};

const opposing = (source: FlowchartPortName, target: FlowchartPortName) => (
  (source === "left" && target === "right")
  || (source === "right" && target === "left")
  || (source === "top" && target === "bottom")
  || (source === "bottom" && target === "top")
);

const segmentTouchesBox = (
  from: { x: number; y: number },
  to: { x: number; y: number },
  box: FlowchartBox,
  padding = 0,
) => {
  const left = box.x - padding;
  const right = box.x + box.width + padding;
  const top = box.y - padding;
  const bottom = box.y + box.height + padding;
  if (Math.abs(from.y - to.y) <= 0.5) {
    return from.y > top && from.y < bottom
      && Math.max(from.x, to.x) > left
      && Math.min(from.x, to.x) < right;
  }
  return from.x > left && from.x < right
    && Math.max(from.y, to.y) > top
    && Math.min(from.y, to.y) < bottom;
};

const canUseOneBend = (
  source: FlowchartBox,
  target: FlowchartBox,
  sourceTerminal: FlowchartTerminal,
  targetTerminal: FlowchartTerminal,
  nodes: FlowchartContextNode[],
) => {
  const horizontalSource = isHorizontalSide(sourceTerminal.side);
  const horizontalTarget = isHorizontalSide(targetTerminal.side);
  if (horizontalSource === horizontalTarget) return false;
  const from = terminalPoint(source, sourceTerminal);
  const to = terminalPoint(target, targetTerminal);
  const corner = horizontalSource ? { x: to.x, y: from.y } : { x: from.x, y: to.y };
  const sourceSign = sourceTerminal.side === "right" || sourceTerminal.side === "bottom" ? 1 : -1;
  const targetSign = targetTerminal.side === "left" || targetTerminal.side === "top" ? 1 : -1;
  const sourceDistance = horizontalSource ? corner.x - from.x : corner.y - from.y;
  const targetDistance = horizontalTarget ? to.x - corner.x : to.y - corner.y;
  if (sourceDistance * sourceSign < 0 || targetDistance * targetSign < 0) return false;
  const sourceId = (source as FlowchartContextNode).id;
  const targetId = (target as FlowchartContextNode).id;
  return nodes.every((other) => (
    other.id === sourceId
    || other.id === targetId
    || (!segmentTouchesBox(from, corner, other) && !segmentTouchesBox(corner, to, other))
  ));
};

export type FlowchartEdgeRouteContext = FlowchartEdgeTerminals & {
  nodes?: FlowchartContextNode[];
};

export const flowchartEdgeRoute = (
  source: FlowchartContextNode,
  target: FlowchartContextNode,
  context: FlowchartEdgeRouteContext,
) => {
  const from = terminalPoint(source, context.source);
  const to = terminalPoint(target, context.target);
  const side = context.source.side;
  const horizontal = isHorizontalSide(side);
  const distance = horizontal ? to.x - from.x : to.y - from.y;
  const clearance = side === "right" || side === "bottom" ? distance : -distance;
  const nodes = context.nodes ?? [];
  if (
    opposing(side, context.target.side)
    && (horizontal ? from.y === to.y : from.x === to.x)
    && clearance > FLOWCHART_EDGE_PADDING
    && !nodes.some((node) => (
      node.id !== source.id && node.id !== target.id && segmentTouchesBox(from, to, node)
    ))
  ) return { name: "normal" as const };
  if (canUseOneBend(source, target, context.source, context.target, nodes)) {
    return { name: "orth" as const };
  }
  return {
    name: "manhattan" as const,
    args: {
      padding: FLOWCHART_EDGE_PADDING,
      step: 8,
      excludeEnds: true,
      excludeNodes: [...new Set([source.id, target.id])],
    },
  };
};
