import type {
  CircuitComponent,
  CircuitSimState,
  CircuitSpec,
} from "@shared/types/circuit";
import type { SimulationIssue } from "@shared/types/envelope";
import { getComponentTerminals } from "./netlist";
import {
  CANVAS_H,
  CANVAS_W,
  MID_Y,
  TOP_RAIL_Y,
  estimateWireCurrent,
  routeWirePath,
  type PlacedComponent,
  type Point,
  type RoutedWire,
} from "./routing";

export type { PlacedComponent, Point, RoutedWire } from "./routing";

export interface CircuitLayout {
  width: number;
  height: number;
  components: PlacedComponent[];
  wires: RoutedWire[];
  junctions: Point[];
}

const HALF_SPAN = 44;

function buildTerminals(
  comp: CircuitComponent,
  x: number,
  y: number,
  orientation: "horizontal" | "vertical",
  flipped: boolean,
): Record<string, Point> {
  const [t1, t2] = getComponentTerminals(comp);
  const p1: Point =
    orientation === "vertical"
      ? { x, y: y - HALF_SPAN }
      : { x: x - HALF_SPAN, y };
  const p2: Point =
    orientation === "vertical"
      ? { x, y: y + HALF_SPAN }
      : { x: x + HALF_SPAN, y };
  return flipped ? { [t1]: p2, [t2]: p1 } : { [t1]: p1, [t2]: p2 };
}

/**
 * Computes a deterministic schematic layout for ANY valid CircuitSpec.
 * Handles single loops, series chains, parallel ladders, shorted batteries,
 * mixed series-parallel graphs, and floating disconnected components.
 */
export function layoutCircuit(
  spec: CircuitSpec,
  state: CircuitSimState | undefined,
  issues: SimulationIssue[],
): CircuitLayout {
  const terminalToNode = state?.terminalToNode ?? {};
  const compStates = state?.components ?? {};
  const shortedIds = new Set(
    issues.filter((i) => i.code === "SHORT_CIRCUIT").map((i) => i.targetId),
  );
  const floatingIds = new Set(
    issues.filter((i) => i.code === "FLOATING_NODE").map((i) => i.targetId),
  );

  const batteries = spec.components.filter((c) => c.type === "battery");
  const others = spec.components.filter((c) => c.type !== "battery");
  const connectedOthers = others.filter((c) => !floatingIds.has(c.id));
  const floatingOthers = others.filter((c) => floatingIds.has(c.id));

  const placed: PlacedComponent[] = [];
  const firstBat = batteries[0];
  const posNode = firstBat ? terminalToNode[`${firstBat.id}.+`] : undefined;
  const negNode = firstBat ? terminalToNode[`${firstBat.id}.-`] : undefined;

  // Place batteries vertically on the left rail (or centered if alone).
  batteries.forEach((bat, idx) => {
    const x =
      connectedOthers.length === 0 && batteries.length === 1
        ? 210
        : 105 + idx * 95;
    placed.push({
      component: bat,
      x,
      y: MID_Y,
      orientation: "vertical",
      terminals: buildTerminals(bat, x, MID_Y, "vertical", false),
      floating: floatingIds.has(bat.id),
    });
  });

  // Pure parallel check: every connected load spans directly between posNode and negNode.
  const isPureParallel =
    posNode !== undefined &&
    negNode !== undefined &&
    posNode !== negNode &&
    connectedOthers.length > 0 &&
    connectedOthers.every((c) => {
      const [t1, t2] = getComponentTerminals(c);
      const n1 = terminalToNode[t1];
      const n2 = terminalToNode[t2];
      return (
        (n1 === posNode && n2 === negNode) || (n1 === negNode && n2 === posNode)
      );
    });

  if (isPureParallel) {
    const count = connectedOthers.length;
    const minX = count === 1 ? 460 : 285;
    const maxX = count === 1 ? 460 : 540;
    connectedOthers.forEach((comp, idx) => {
      const [t1] = getComponentTerminals(comp);
      const flipped = terminalToNode[t1] === negNode;
      const x =
        count === 1
          ? minX
          : Math.round(minX + (idx * (maxX - minX)) / (count - 1));
      placed.push({
        component: comp,
        x,
        y: MID_Y,
        orientation: "vertical",
        terminals: buildTerminals(comp, x, MID_Y, "vertical", flipped),
        floating: false,
      });
    });
  } else if (connectedOthers.length > 0) {
    // Layered BFS layout from posNode across all drawn elements (including open switches).
    const adj = new Map<string, Set<string>>();
    for (const c of connectedOthers) {
      const [t1, t2] = getComponentTerminals(c);
      const n1 = terminalToNode[t1];
      const n2 = terminalToNode[t2];
      if (!n1 || !n2) continue;
      if (!adj.has(n1)) adj.set(n1, new Set());
      if (!adj.has(n2)) adj.set(n2, new Set());
      adj.get(n1)!.add(n2);
      adj.get(n2)!.add(n1);
    }

    const dist = new Map<string, number>();
    const startNode =
      posNode ?? terminalToNode[getComponentTerminals(connectedOthers[0])[0]];
    if (startNode) {
      dist.set(startNode, 0);
      const q = [startNode];
      while (q.length > 0) {
        const cur = q.shift()!;
        const d = dist.get(cur)!;
        for (const nxt of adj.get(cur) ?? []) {
          if (!dist.has(nxt) && nxt !== negNode) {
            dist.set(nxt, d + 1);
            q.push(nxt);
          }
        }
      }
      if (negNode && !dist.has(negNode)) {
        dist.set(negNode, connectedOthers.length + 1);
      }
    }

    const layers = new Map<number, CircuitComponent[]>();
    for (const comp of connectedOthers) {
      const [t1, t2] = getComponentTerminals(comp);
      const layer = Math.min(
        dist.get(terminalToNode[t1]) ?? 0,
        dist.get(terminalToNode[t2]) ?? 0,
      );
      if (!layers.has(layer)) layers.set(layer, []);
      layers.get(layer)!.push(comp);
    }

    const sortedLayers = Array.from(layers.keys()).sort((a, b) => a - b);
    const layerCount = sortedLayers.length;
    const startX = layerCount === 1 ? 375 : 265;
    const endX = layerCount === 1 ? 375 : 515;

    sortedLayers.forEach((layerKey, colIdx) => {
      const items = layers.get(layerKey)!;
      const x =
        layerCount === 1
          ? startX
          : Math.round(startX + (colIdx * (endX - startX)) / (layerCount - 1));
      items.forEach((comp, rowIdx) => {
        const [t1, t2] = getComponentTerminals(comp);
        const flipped =
          (dist.get(terminalToNode[t1]) ?? 0) >
          (dist.get(terminalToNode[t2]) ?? 0);
        const y =
          items.length === 1
            ? TOP_RAIL_Y
            : Math.round(TOP_RAIL_Y + rowIdx * 96);
        placed.push({
          component: comp,
          x,
          y,
          orientation: "horizontal",
          terminals: buildTerminals(comp, x, y, "horizontal", flipped),
          floating: false,
        });
      });
    });
  }

  // Place disconnected/floating parts neatly in the bottom-right staging zone.
  floatingOthers.forEach((comp, idx) => {
    const x = Math.min(570, 320 + idx * 145);
    const y = 334;
    placed.push({
      component: comp,
      x,
      y,
      orientation: "horizontal",
      terminals: buildTerminals(comp, x, y, "horizontal", false),
      floating: true,
    });
  });

  const termOwner = new Map<string, PlacedComponent>();
  const termPoint = new Map<string, Point>();
  for (const p of placed) {
    for (const [t, pt] of Object.entries(p.terminals)) {
      termOwner.set(t, p);
      termPoint.set(t, pt);
    }
  }

  const hasShort = shortedIds.size > 0;
  const wires: RoutedWire[] = [];
  const terminalDegree = new Map<string, number>();

  spec.connections.forEach(([from, to], idx) => {
    const p1 = termPoint.get(from);
    const p2 = termPoint.get(to);
    const c1 = termOwner.get(from);
    const c2 = termOwner.get(to);
    if (!p1 || !p2 || !c1 || !c2) return;

    terminalDegree.set(from, (terminalDegree.get(from) ?? 0) + 1);
    terminalDegree.set(to, (terminalDegree.get(to) ?? 0) + 1);

    const path = routeWirePath(p1, p2, c1, c2);
    const current = estimateWireCurrent(from, to, compStates);
    const shorted =
      hasShort &&
      (shortedIds.has(c1.component.id) ||
        shortedIds.has(c2.component.id) ||
        Math.abs(current) > 100);

    wires.push({ id: `w-${idx}`, from, to, path, current, shorted });
  });

  const junctions: Point[] = [];
  for (const [term, deg] of terminalDegree.entries()) {
    if (deg >= 2) {
      const pt = termPoint.get(term);
      if (pt) junctions.push(pt);
    }
  }

  return { width: CANVAS_W, height: CANVAS_H, components: placed, wires, junctions };
}
