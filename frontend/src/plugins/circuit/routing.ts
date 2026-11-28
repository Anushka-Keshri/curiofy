import type { CircuitComponent, ComponentSimState } from "@shared/types/circuit";

export interface Point {
  x: number;
  y: number;
}

export interface PlacedComponent {
  component: CircuitComponent;
  x: number;
  y: number;
  orientation: "horizontal" | "vertical";
  /** Terminal coordinates keyed by full terminal string (e.g. "B1.+"). */
  terminals: Record<string, Point>;
  floating: boolean;
}

export interface RoutedWire {
  id: string;
  from: string;
  to: string;
  path: string;
  /** Signed current in A along from -> to (positive flows forward, negative reverses). */
  current: number;
  shorted: boolean;
}

export const CANVAS_W = 680;
export const CANVAS_H = 380;
export const TOP_RAIL_Y = 92;
export const MID_Y = 190;
export const BOT_RAIL_Y = 288;

/** Conventional current leaving the given terminal (>0 leaves terminal into wire). */
function terminalOutflow(
  term: string,
  compStates: Record<string, ComponentSimState>,
): number {
  const dot = term.lastIndexOf(".");
  const id = term.slice(0, dot);
  const pin = term.slice(dot + 1);
  const st = compStates[id];
  if (!st) return 0;
  if (st.type === "battery") {
    return pin === "+" ? st.current : -st.current;
  }
  // Passive elements define current positive from a -> b (so b pushes current out)
  return pin === "b" ? st.current : -st.current;
}

/** Estimates branch wire current magnitude and direction for SVG flow animation. */
export function estimateWireCurrent(
  from: string,
  to: string,
  compStates: Record<string, ComponentSimState>,
): number {
  const outFrom = terminalOutflow(from, compStates);
  const inTo = -terminalOutflow(to, compStates);
  if (Math.abs(outFrom) < 1e-5 || Math.abs(inTo) < 1e-5) return 0;
  // At parallel junctions, the smaller-magnitude endpoint matches the branch current.
  if (Math.sign(outFrom) === Math.sign(inTo)) {
    return Math.sign(outFrom) * Math.min(Math.abs(outFrom), Math.abs(inTo));
  }
  return Math.abs(outFrom) <= Math.abs(inTo) ? outFrom : inTo;
}

/** Routes clean orthogonal (Manhattan) SVG paths between two component terminals. */
export function routeWirePath(
  p1: Point,
  p2: Point,
  fromComp: PlacedComponent,
  toComp: PlacedComponent,
): string {
  // Direct wire across the same component (e.g. shorted battery)
  if (fromComp.component.id === toComp.component.id) {
    const loopX = Math.min(CANVAS_W - 70, p1.x + 190);
    const topY = Math.min(p1.y, p2.y) - 38;
    const botY = Math.max(p1.y, p2.y) + 38;
    return `M ${p1.x} ${p1.y} L ${p1.x} ${topY} L ${loopX} ${topY} L ${loopX} ${botY} L ${p2.x} ${botY} L ${p2.x} ${p2.y}`;
  }

  // Both terminals sit on the top side of vertical components -> shared top rail
  if (
    fromComp.orientation === "vertical" &&
    toComp.orientation === "vertical" &&
    p1.y < fromComp.y &&
    p2.y < toComp.y
  ) {
    return `M ${p1.x} ${p1.y} L ${p1.x} ${TOP_RAIL_Y} L ${p2.x} ${TOP_RAIL_Y} L ${p2.x} ${p2.y}`;
  }

  // Both terminals sit on the bottom side of vertical components -> shared bottom rail
  if (
    fromComp.orientation === "vertical" &&
    toComp.orientation === "vertical" &&
    p1.y > fromComp.y &&
    p2.y > toComp.y
  ) {
    return `M ${p1.x} ${p1.y} L ${p1.x} ${BOT_RAIL_Y} L ${p2.x} ${BOT_RAIL_Y} L ${p2.x} ${p2.y}`;
  }

  // Return wire from horizontal chain back to left-rail battery '-' terminal
  const goesToLeftBottom =
    toComp.orientation === "vertical" && p2.y > toComp.y && p1.x > p2.x + 80;
  if (goesToLeftBottom) {
    const rightX = Math.min(CANVAS_W - 45, Math.max(p1.x + 56, 596));
    return `M ${p1.x} ${p1.y} L ${rightX} ${p1.y} L ${rightX} ${BOT_RAIL_Y} L ${p2.x} ${BOT_RAIL_Y} L ${p2.x} ${p2.y}`;
  }
  const comesFromLeftBottom =
    fromComp.orientation === "vertical" && p1.y > fromComp.y && p2.x > p1.x + 80;
  if (comesFromLeftBottom) {
    const rightX = Math.min(CANVAS_W - 45, Math.max(p2.x + 56, 596));
    return `M ${p1.x} ${p1.y} L ${p1.x} ${BOT_RAIL_Y} L ${rightX} ${BOT_RAIL_Y} L ${rightX} ${p2.y} L ${p2.x} ${p2.y}`;
  }

  if (Math.abs(p1.y - p2.y) < 1) {
    return `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`;
  }
  if (fromComp.orientation === "vertical" && toComp.orientation === "horizontal") {
    return `M ${p1.x} ${p1.y} L ${p1.x} ${p2.y} L ${p2.x} ${p2.y}`;
  }
  if (fromComp.orientation === "horizontal" && toComp.orientation === "vertical") {
    return `M ${p1.x} ${p1.y} L ${p2.x} ${p1.y} L ${p2.x} ${p2.y}`;
  }

  const midX = Math.round((p1.x + p2.x) / 2);
  return `M ${p1.x} ${p1.y} L ${midX} ${p1.y} L ${midX} ${p2.y} L ${p2.x} ${p2.y}`;
}

