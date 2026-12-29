import type { ReactNode } from "react";
import { PanelRegistry, type PanelDefinition } from "@chat/core/contracts";

export type WorkbenchPanelDefinition = PanelDefinition<ReactNode>;

export function createWorkbenchPanelRegistry(
  panels: readonly WorkbenchPanelDefinition[] = [],
): PanelRegistry<ReactNode> {
  const registry = new PanelRegistry<ReactNode>();
  for (const panel of panels) {
    registry.register(panel);
  }
  return registry;
}
