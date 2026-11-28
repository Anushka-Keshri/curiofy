import type {
  CircuitConnection,
  CircuitPatchOp,
  CircuitSpec,
} from "@shared/types/circuit";

function sameConnection(a: CircuitConnection, b: CircuitConnection): boolean {
  return (a[0] === b[0] && a[1] === b[1]) || (a[0] === b[1] && a[1] === b[0]);
}

/**
 * Purely applies an ordered list of patch ops (returned by /api/ask or UI edits)
 * to produce a new CircuitSpec without mutating the original.
 */
export function applyCircuitPatch(
  spec: CircuitSpec,
  ops: CircuitPatchOp[],
): CircuitSpec {
  let components = spec.components.map((c) => ({ ...c }));
  let connections: CircuitConnection[] = spec.connections.map(([a, b]) => [
    a,
    b,
  ]);

  for (const op of ops) {
    switch (op.op) {
      case "add_component": {
        const comp = op.component;
        if (
          !comp ||
          typeof comp.id !== "string" ||
          !comp.id.trim() ||
          !["battery", "resistor", "bulb", "switch"].includes(comp.type)
        ) {
          break;
        }
        const idx = components.findIndex((c) => c.id === comp.id);
        if (idx >= 0) {
          components[idx] = { ...comp };
        } else {
          components.push({ ...comp });
        }
        break;
      }

      case "remove_component": {
        components = components.filter((c) => c.id !== op.id);
        const prefix = `${op.id}.`;
        connections = connections.filter(
          ([a, b]) => !a.startsWith(prefix) && !b.startsWith(prefix),
        );
        break;
      }

      case "set_value": {
        components = components.map((c) => {
          if (c.id !== op.id) return c;
          if (c.type === "battery" && op.field === "voltage" && typeof op.value === "number") {
            return { ...c, voltage: op.value };
          }
          if (
            (c.type === "resistor" || c.type === "bulb") &&
            op.field === "resistance" &&
            typeof op.value === "number"
          ) {
            return { ...c, resistance: op.value };
          }
          if (
            c.type === "bulb" &&
            op.field === "rated_voltage" &&
            typeof op.value === "number"
          ) {
            return { ...c, rated_voltage: op.value };
          }
          if (c.type === "switch" && op.field === "closed" && typeof op.value === "boolean") {
            return { ...c, closed: op.value };
          }
          return c;
        });
        break;
      }

      case "connect": {
        const edge: CircuitConnection = [op.from, op.to];
        if (!connections.some((c) => sameConnection(c, edge))) {
          connections.push(edge);
        }
        break;
      }

      case "disconnect": {
        const edge: CircuitConnection = [op.from, op.to];
        connections = connections.filter((c) => !sameConnection(c, edge));
        break;
      }

      case "toggle_switch": {
        components = components.map((c) => {
          if (c.id !== op.id || c.type !== "switch") return c;
          return {
            ...c,
            closed: typeof op.closed === "boolean" ? op.closed : !c.closed,
          };
        });
        break;
      }
    }
  }

  return { components, connections };
}

