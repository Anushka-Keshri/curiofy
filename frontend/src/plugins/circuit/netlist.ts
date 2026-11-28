import type { CircuitComponent, CircuitSpec } from "@shared/types/circuit";

export function getComponentTerminals(comp: CircuitComponent): [string, string] {
  if (comp.type === "battery") {
    return [`${comp.id}.+`, `${comp.id}.-`];
  }
  return [`${comp.id}.a`, `${comp.id}.b`];
}

/** Disjoint-set union to collapse wired terminals into equipotential electrical nodes. */
class UnionFind {
  private parent = new Map<string, string>();

  add(item: string): void {
    if (!this.parent.has(item)) this.parent.set(item, item);
  }

  find(item: string): string {
    let root = item;
    while (this.parent.get(root) !== root) {
      root = this.parent.get(root)!;
    }
    let cur = item;
    while (cur !== root) {
      const next = this.parent.get(cur)!;
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }

  has(item: string): boolean {
    return this.parent.has(item);
  }
}

export interface CircuitTopology {
  allNodeIds: string[];
  terminalToNode: Record<string, string>;
  wiredTerminals: Set<string>;
  reachableNodes: Set<string>;
  floatingComponentIds: Set<string>;
  floatingTerminals: Map<string, string>;
}

/**
 * Resolves wire connections into electrical nodes, picks GND (first battery '-'),
 * and runs BFS over conducting components to detect floating islands/terminals.
 */
export function analyzeTopology(spec: CircuitSpec): CircuitTopology {
  const uf = new UnionFind();
  const wiredTerminals = new Set<string>();

  for (const comp of spec.components) {
    const [t1, t2] = getComponentTerminals(comp);
    uf.add(t1);
    uf.add(t2);
  }

  for (const [from, to] of spec.connections) {
    if (uf.has(from) && uf.has(to)) {
      uf.union(from, to);
      wiredTerminals.add(from);
      wiredTerminals.add(to);
    }
  }

  const firstBattery = spec.components.find((c) => c.type === "battery");
  const groundRoot = firstBattery
    ? uf.find(`${firstBattery.id}.-`)
    : spec.components.length > 0
      ? uf.find(getComponentTerminals(spec.components[0])[0])
      : "";

  const rootToNodeId = new Map<string, string>();
  const terminalToNode: Record<string, string> = {};
  let nextNodeNum = 1;

  if (groundRoot) rootToNodeId.set(groundRoot, "GND");
  for (const comp of spec.components) {
    for (const term of getComponentTerminals(comp)) {
      const root = uf.find(term);
      if (!rootToNodeId.has(root)) {
        rootToNodeId.set(root, `N${nextNodeNum++}`);
      }
      terminalToNode[term] = rootToNodeId.get(root)!;
    }
  }

  // BFS from GND through conducting components (open switches break connectivity).
  const adj = new Map<string, Set<string>>();
  const addEdge = (u: string, v: string) => {
    if (!adj.has(u)) adj.set(u, new Set());
    if (!adj.has(v)) adj.set(v, new Set());
    adj.get(u)!.add(v);
    adj.get(v)!.add(u);
  };

  for (const comp of spec.components) {
    if (comp.type === "switch" && !comp.closed) continue;
    const [t1, t2] = getComponentTerminals(comp);
    addEdge(terminalToNode[t1], terminalToNode[t2]);
  }

  const reachableNodes = new Set<string>();
  if (groundRoot) {
    const queue = ["GND"];
    reachableNodes.add("GND");
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const nxt of adj.get(cur) ?? []) {
        if (!reachableNodes.has(nxt)) {
          reachableNodes.add(nxt);
          queue.push(nxt);
        }
      }
    }
  }

  const floatingComponentIds = new Set<string>();
  const floatingTerminals = new Map<string, string>();
  for (const comp of spec.components) {
    const [t1, t2] = getComponentTerminals(comp);
    const n1 = terminalToNode[t1];
    const n2 = terminalToNode[t2];
    const unreachable = !reachableNodes.has(n1) || !reachableNodes.has(n2);
    const dangling = !wiredTerminals.has(t1) || !wiredTerminals.has(t2);
    if (unreachable || dangling) {
      floatingComponentIds.add(comp.id);
      const culprit = !wiredTerminals.has(t1)
        ? t1
        : !wiredTerminals.has(t2)
          ? t2
          : !reachableNodes.has(n1)
            ? t1
            : t2;
      floatingTerminals.set(comp.id, culprit);
    }
  }

  return {
    allNodeIds: Array.from(rootToNodeId.values()),
    terminalToNode,
    wiredTerminals,
    reachableNodes,
    floatingComponentIds,
    floatingTerminals,
  };
}

