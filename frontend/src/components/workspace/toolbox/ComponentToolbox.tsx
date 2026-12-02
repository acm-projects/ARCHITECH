"use client";

import { useState, type CSSProperties, type ReactNode } from "react";

import { Layers, MoreHorizontal, Puzzle, X } from "lucide-react";

import CanvasPanel from "./CanvasPanel";
import ComponentGlyph from "../ComponentGlyph";
import { CATEGORY_ICONS } from "./categoryIcons";
import {
  FAMILY_COLORS,
  type ComponentFamily,
  componentGroups,
  writeComponentDragData,
} from "../componentCatalog";
import { setComponentDragImage } from "./dragPreview";
import type { ArchitectureNodeData } from "../nodes/ArchitectureNode";
import type { CustomTechnology } from "../../../lib/projects/customTechnologies";

// One row of the menu, used by category panels, the full library and "From your repo". Clicking
// it (or Enter / Space) places the component on the canvas; dragging it places it where it is
// dropped.
function AddRow({
  data,
  label,
  title,
  glyph,
  color,
  onAdd,
}: {
  data: ArchitectureNodeData;
  label: string;
  // A short tooltip; catalog rows have none, so hovering the list stays quiet.
  title?: string;
  glyph: ArchitectureNodeData["type"];
  color: string;
  onAdd: (data: ArchitectureNodeData) => void;
}) {
  return (
    <button
      type="button"
      draggable
      aria-label={`Add ${label}`}
      title={title}
      onClick={() => onAdd(data)}
      onDragStart={(event) => {
        writeComponentDragData(event.dataTransfer, data);
        setComponentDragImage(event.dataTransfer, label, event.currentTarget.querySelector("svg"), color);
      }}
      style={{ "--ax-family": color } as CSSProperties}
      className="ax-item"
    >
      <ComponentGlyph type={glyph} className="ax-item-glyph" />
      <span className="ax-component-name min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
}

// A technology from the project's imported repository that the app does not model places a
// Custom component named after it, measured as what it acts like (if known).
const customTechnologyData = (technology: CustomTechnology): ArchitectureNodeData => ({
  type: "custom",
  label: technology.name,
  properties: { technology: technology.name, ...(technology.actsAs ? { actsAs: technology.actsAs } : {}) },
});

// Match the catalog's families; component definitions and ordering stay in the catalog.
const CATEGORIES = componentGroups("");

// A canvas tool that shares the bar with the library (Ask Archie, Live estimates, Design check).
// Each toggles its own right panel, independent of the library and of the other tools.
export type ToolboxTool = {
  key: string;
  label: string;
  icon: ReactNode;
  // Short real state on the button, such as an issue count.
  badge?: string;
  notification?: ReactNode;
  open: boolean;
  disabled?: boolean;
  title?: string;
  onToggle: () => void;
};

export default function ComponentToolbox({
  customTechnologies = [],
  tools = [],
  onAdd,
}: {
  // Technologies from the project's imported repository; shown under "From your repo".
  customTechnologies?: readonly CustomTechnology[];
  tools?: readonly ToolboxTool[];
  // Places a clicked component on the canvas.
  onAdd: (data: ArchitectureNodeData) => void;
}) {
  // null closes the flyout; a family opens only its components; "all" is the More library;
  // "repo" is the imported repository's own technologies.
  const [category, setCategory] = useState<ComponentFamily | "all" | "repo" | null>(null);
  const [query, setQuery] = useState("");
  const groups =
    category === "repo" ? [] : componentGroups(query).filter((group) => category === "all" || group.family === category);
  const title =
    category === "repo"
      ? "From your repo"
      : (CATEGORIES.find((group) => group.family === category)?.label ?? "Components");
  // Clear the old search when switching categories.
  const selectCategory = (next: ComponentFamily | "all" | "repo" | null) => {
    if (next === category) return;
    setCategory(next);
    setQuery("");
  };

  return (
    <CanvasPanel
      side="left"
      hoverFlyout
      label="Components"
      wide={category === "all"}
      icon={<Layers size={16} aria-hidden="true" />}
      expanded={category !== null}
      onExpandedChange={(open) => { if (!open) selectCategory(null); }}
      rail={
        <ul aria-label="Component categories">
          {[...CATEGORIES.map(({ family, label }) => ({ key: family, label, Icon: CATEGORY_ICONS[family] })),
            { key: "all" as const, label: "More", Icon: MoreHorizontal },
            ...(customTechnologies.length > 0 ? [{ key: "repo" as const, label: "From your repo", Icon: Puzzle }] : [])].map(({ key, label, Icon }) => (
            <li key={key} className={key === "all" ? "ax-library-divider" : undefined}>
              <button type="button" className="ax-panel-handle" aria-label={label}
                style={{ "--ax-family": key === "all" || key === "repo" ? "var(--ax-ink-soft)" : FAMILY_COLORS[key] } as CSSProperties}
                aria-expanded={category === key}
                onPointerEnter={event => { if (event.pointerType === "mouse") selectCategory(key); }}
                onFocus={() => selectCategory(key)}
                onClick={() => selectCategory(key)}>
                <Icon size={22} color={key === "all" || key === "repo" ? undefined : FAMILY_COLORS[key]} aria-hidden="true" />
                <span className="ax-rail-name" aria-hidden="true">{label}</span>
              </button>
            </li>
          ))}
          {tools.length > 0 && <li className="ax-rail-separator" aria-hidden="true" />}
          {tools.map((tool) => (
            <li key={tool.key} className="ax-tool-item">
              {tool.notification}
              <button type="button" className="ax-panel-handle" data-tool={tool.key}
                aria-label={tool.badge ? `${tool.label}, ${tool.badge}` : tool.label}
                aria-expanded={tool.open} disabled={tool.disabled} title={tool.disabled ? tool.title : tool.label}
                onClick={() => { selectCategory(null); tool.onToggle(); }}>
                {tool.icon}
                {tool.badge && <span className="ax-rail-badge" aria-hidden="true">{tool.badge}</span>}
                <span className="ax-rail-name" aria-hidden="true">{tool.label}</span>
              </button>
            </li>
          ))}
        </ul>
      }
    >
      <div className="ax-component-menu flex min-h-0 flex-col p-3">
        {/* The folder tab: More's holds its search, a category's holds its name. */}
        <div className="ax-component-menu-header flex shrink-0 items-center justify-between gap-2 pb-2">
          {category === "all" ? <div className="ax-search min-w-0 flex-1">
            <ComponentGlyph type="search" className="ax-search-glyph" />
            <input type="search" value={query} placeholder="Search" aria-label="Search"
              autoComplete="off" onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Escape") selectCategory(null); }} className="ax-search-input" />
          </div> : <h2 className="ax-panel-title">{title}</h2>}
          <button type="button" className="ax-icon-btn shrink-0" aria-label="Close components" onClick={() => selectCategory(null)}>
            <X size={14} aria-hidden="true" />
          </button>
        </div>
        {/* Only the list scrolls; the title, close control, and search remain available. */}
        <div className="ax-component-list">
          {category === "repo" && (
            <section aria-label="From your repo">
              <p className="ax-tech-basis">Found in your imported repository. Drawn and connected, but not measured in Run Design.</p>
              <ul className="ax-component-options">
                {customTechnologies.map((technology) => (
                  <li key={technology.id}>
                    <AddRow data={customTechnologyData(technology)} label={technology.name}
                      title={technology.evidence.join("\n")} glyph="custom" color={FAMILY_COLORS.general} onAdd={onAdd} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {category !== "repo" && groups.length === 0 && <p className="ax-card-body">No matching components</p>}
          {groups.map((group) => (
            <section key={group.family} aria-label={group.label} className="ax-library-group">
              {category === "all" && <h3 className="ax-section-label">{group.label}</h3>}
              <ul className="ax-component-options">
                {group.components.map((component) => (
                  <li key={component.type}>
                    <AddRow data={component} label={component.label}
                      glyph={component.type} color={FAMILY_COLORS[component.family]} onAdd={onAdd} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </CanvasPanel>
  );
}
