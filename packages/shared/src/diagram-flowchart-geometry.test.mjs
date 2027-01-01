import { describe, expect, test } from "bun:test";
import { DIAGRAM_SCHEMA_VERSION } from "./diagram.ts";
import { computeDiagramLayoutResult } from "./diagram-layout.ts";
import {
  flowchartEdgeIsStraight,
  flowchartEdgeRoute,
  flowchartEdgeTerminals,
  flowchartTerminalAnchor,
} from "./diagram-flowchart-style.ts";
import { diagramDocumentToX6Cells } from "./diagram-view.ts";
import { flowchartNodePresentation } from "./diagram-node-presentation.ts";

const node = (id, label, shape = "process") => ({
  id,
  label,
  shape,
  x: 0,
  y: 0,
  ...flowchartNodePresentation(shape, label),
});

const edge = (id, source, target, label) => ({
  id,
  source,
  target,
  ...(label ? { label } : {}),
});

const document = (directionNodes, edges) => ({
  schemaVersion: DIAGRAM_SCHEMA_VERSION,
  kind: "flowchart",
  nodes: [node("start", "开始", "terminator"), ...directionNodes],
  edges,
});

const branchDocument = (direction) => {
  const nodes = [
    node("check", "是否正常", "decision"),
    node("normal", "正常"),
    node("error", "异常以及需要人工补充的很长说明", "process"),
    node("retry", "重试"),
    node("end", "结束", "terminator"),
  ];
  const edges = [
    edge("start-check", "start", "check"),
    edge("normal-edge", "check", "normal", "正常"),
    edge("error-edge", "check", "error", "异常"),
    edge("retry-edge", "check", "retry", "其他"),
    edge("normal-end", "normal", "end"),
    edge("error-end", "error", "end"),
    edge("retry-end", "retry", "end"),
  ];
  return { kind: "flowchart", direction, nodes, edges };
};

const terminalBoxes = (_spec, nodes) => nodes.map((item) => ({
  id: item.id,
  shape: item.shape,
  ...item,
}));

describe("flowchart layout geometry", () => {
  test("repeated layout is deterministic after its positions are written back", () => {
    const spec = branchDocument("top-to-bottom");
    const initial = document(spec.nodes, spec.edges);
    const first = computeDiagramLayoutResult(initial, { direction: spec.direction });
    const second = computeDiagramLayoutResult(initial, { direction: spec.direction });
    const writtenBack = {
      ...initial,
      nodes: initial.nodes.map((entry) => ({ ...entry, ...first.nodes[entry.id] })),
    };
    expect(second).toEqual(first);
    expect(computeDiagramLayoutResult(writtenBack, { direction: spec.direction })).toEqual(first);
  });

  test("TD decisions center three unequal-height siblings and fan them without extra bends", () => {
    const spec = branchDocument("top-to-bottom");
    const input = document(spec.nodes, spec.edges);
    const layout = computeDiagramLayoutResult(input, { direction: spec.direction });
    const check = layout.nodes.check;
    const siblings = ["normal", "retry", "error"]
      .map((id) => ({ id, ...layout.nodes[id] }))
      .sort((left, right) => left.x - right.x);
    const parentCenter = check.x + check.width / 2;

    expect(new Set(siblings.map((item) => item.y + item.height / 2)).size).toBe(1);
    expect((siblings[0].x + siblings[0].width / 2 + siblings[2].x + siblings[2].width / 2) / 2).toBe(parentCenter);
    expect(siblings[1].x - (siblings[0].x + siblings[0].width)).toBe(44);
    expect(siblings[2].x - (siblings[1].x + siblings[1].width)).toBe(44);

    const boxes = terminalBoxes(spec, input.nodes.map((entry) => ({ ...entry, ...layout.nodes[entry.id] })));
    const terminals = flowchartEdgeTerminals(boxes, spec.edges, "top-to-bottom");
    const edgeFor = (sibling) => spec.edges.find((item) => item.target === sibling.id).id;
    expect(terminals.get(edgeFor(siblings[0]))?.source.side).toBe("left");
    expect(terminals.get(edgeFor(siblings[0]))?.target.side).toBe("top");
    expect(terminals.get(edgeFor(siblings[2]))?.source.side).toBe("right");
    expect(terminals.get(edgeFor(siblings[2]))?.target.side).toBe("top");
    expect(terminals.get(edgeFor(siblings[1]))?.source.side).toBe("bottom");
    expect(terminals.get(edgeFor(siblings[1]))?.target.side).toBe("top");

    const byId = new Map(boxes.map((item) => [item.id, item]));
    expect(flowchartEdgeRoute(byId.get("check"), byId.get(siblings[0].id), {
      source: terminals.get(edgeFor(siblings[0])).source,
      target: terminals.get(edgeFor(siblings[0])).target,
      nodes: boxes,
    }).name).toBe("orth");
    expect(flowchartEdgeRoute(byId.get("check"), byId.get(siblings[1].id), {
      source: terminals.get(edgeFor(siblings[1])).source,
      target: terminals.get(edgeFor(siblings[1])).target,
      nodes: boxes,
    }).name).toBe("normal");

    const boundsWidth = Math.max(...boxes.map((item) => item.x + item.width))
      - Math.min(...boxes.map((item) => item.x));
    expect(boundsWidth).toBeLessThanOrEqual(900);
  });

  test("LR decisions use the same top/middle/bottom fan and keep equal-rank centers aligned", () => {
    const spec = branchDocument("left-to-right");
    const input = document(spec.nodes, spec.edges);
    const layout = computeDiagramLayoutResult(input, { direction: spec.direction });
    const check = layout.nodes.check;
    const siblings = ["normal", "retry", "error"]
      .map((id) => ({ id, ...layout.nodes[id] }))
      .sort((left, right) => left.y - right.y);

    expect(new Set(siblings.map((item) => item.x + item.width / 2)).size).toBe(1);
    expect((siblings[0].y + siblings[0].height / 2 + siblings[2].y + siblings[2].height / 2) / 2)
      .toBeCloseTo(check.y + check.height / 2, 0);
    expect(siblings[1].y - (siblings[0].y + siblings[0].height)).toBe(44);
    expect(siblings[2].y - (siblings[1].y + siblings[1].height)).toBe(44);

    const boxes = terminalBoxes(spec, input.nodes.map((entry) => ({ ...entry, ...layout.nodes[entry.id] })));
    const terminals = flowchartEdgeTerminals(boxes, spec.edges, "left-to-right");
    const edgeFor = (sibling) => spec.edges.find((item) => item.target === sibling.id).id;
    expect(terminals.get(edgeFor(siblings[0]))?.source.side).toBe("top");
    expect(terminals.get(edgeFor(siblings[1]))?.source.side).toBe("right");
    expect(terminals.get(edgeFor(siblings[2]))?.source.side).toBe("bottom");
    siblings.forEach((sibling) => expect(terminals.get(edgeFor(sibling))?.target.side).toBe("left"));
  });

  test("near alignment stays straight by shifting shared face anchors instead of drawing a diagonal", () => {
    const source = { id: "source", x: 80, y: 40, width: 176, height: 56 };
    const target = { id: "target", x: 103, y: 180, width: 176, height: 84 };
    const edges = [edge("straight", "source", "target")];
    const terminals = flowchartEdgeTerminals([source, target], edges, "top-to-bottom");
    const geometry = {
      source: terminals.get("straight").source,
      target: terminals.get("straight").target,
      nodes: [source, target],
    };
    const sourceAnchor = flowchartTerminalAnchor(geometry.source);
    const targetAnchor = flowchartTerminalAnchor(geometry.target);

    expect(sourceAnchor.name).toBe("bottom");
    expect(targetAnchor.name).toBe("top");
    expect(sourceAnchor.args.dx + source.x + source.width / 2)
      .toBe(targetAnchor.args.dx + target.x + target.width / 2);
    expect(flowchartEdgeIsStraight(source, target)).toBe(false);
    expect(flowchartEdgeRoute(source, target, geometry).name).toBe("normal");
  });

  test("shared projection derives the same anchors as editor geometry after a sibling moves", () => {
    const spec = branchDocument("top-to-bottom");
    const input = document(spec.nodes, spec.edges);
    const layout = computeDiagramLayoutResult(input, { direction: spec.direction });
    input.nodes = input.nodes.map((entry) => ({
      ...entry,
      ...layout.nodes[entry.id],
      ...(entry.id === "normal" ? { x: layout.nodes.normal.x - 10 } : {}),
    }));
    const boxes = input.nodes.map((entry) => ({ ...entry }));
    const terminals = flowchartEdgeTerminals(boxes, input.edges, "top-to-bottom");
    const projected = diagramDocumentToX6Cells(input, "light");

    for (const id of ["normal-edge", "error-edge", "retry-edge"]) {
      const edgeCell = projected.edges.find((entry) => entry.id === id);
      expect(edgeCell.source.anchor).toEqual(flowchartTerminalAnchor(terminals.get(id).source));
      expect(edgeCell.target.anchor).toEqual(flowchartTerminalAnchor(terminals.get(id).target));
    }
  });

  test("keeps ordinary chains straight and returning loops on the existing side corridor", () => {
    const nodes = [
      { id: "one", x: 80, y: 40, width: 176, height: 56 },
      { id: "two", x: 80, y: 160, width: 176, height: 56 },
      { id: "three", x: 80, y: 280, width: 176, height: 56 },
    ];
    const edges = [
      edge("chain-1", "one", "two"),
      edge("chain-2", "two", "three"),
      edge("loop", "three", "one"),
    ];
    const terminals = flowchartEdgeTerminals(nodes, edges, "top-to-bottom");
    expect(terminals.get("chain-1").source.side).toBe("bottom");
    expect(terminals.get("chain-1").target.side).toBe("top");
    expect(flowchartEdgeRoute(nodes[0], nodes[1], {
      ...terminals.get("chain-1"),
      nodes,
    }).name).toBe("normal");
    expect(terminals.get("loop").source.side).toBe("left");
    expect(terminals.get("loop").target.side).toBe("left");
    expect(flowchartEdgeRoute(nodes[2], nodes[0], {
      ...terminals.get("loop"),
      nodes,
    }).name).toBe("manhattan");
  });
});
