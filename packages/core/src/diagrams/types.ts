/**
 * Unified Diagram Driver Types & Interfaces
 *
 * A DiagramDriver is the single contract every diagram type implements. The
 * canvas layer only talks to this interface — it never branches on diagram
 * type. Adding a new diagram means adding one package (parser, serializer,
 * mutations, view projection, DOM adapter) and registering its driver.
 */

import {
  FlowchartDirection,
  MermaidEdgeDef,
  MermaidNodeDef,
  MermaidSubgraphDef,
} from './viewModel';
import { MermaidTheme, NotePosition, DiagramNoteDetails, DiagramAccessibility } from './common';
import { NodeLinkDetails } from './nodeLinks';


export type SupportedDiagramType =
  | 'flowchart'
  | 'stateDiagram'
  | 'sequenceDiagram'
  | 'classDiagram'
  | 'erDiagram'
  | 'journey'
  | 'gantt'
  | 'pie'
  | 'quadrantChart'
  | 'requirementDiagram'
  | 'gitGraph'
  | 'c4'
  | 'mindmap'
  | 'timeline'
  | 'sankey'
  | 'xychart'
  | 'block'
  | 'packet'
  | 'kanban'
  | 'architecture'
  | 'zenuml'
  | 'useCaseDiagram'
  | 'agentflow'
  | 'unknown';

export interface DiagramTemplate {
  type: SupportedDiagramType;
  label: string;
  description: string;
  defaultCode: string;
}

/**
 * Diagram-agnostic view projection. The flowchart-shaped display types are
 * reused as the shared view-model for every diagram kind; drivers map their
 * native AST onto it (read-only — mutations go through DiagramMutations,
 * never by editing the projection).
 */
export interface ViewProjection {
  nodes: Map<string, MermaidNodeDef>;
  edges: MermaidEdgeDef[];
  subgraphs: Map<string, MermaidSubgraphDef>;
  direction: FlowchartDirection | undefined;
}

/** What the canvas UI offers for this diagram kind. */
export interface DiagramCapabilities {
  /** Whether this diagram type supports visual interactive editing. Defaults to true. */
  editable?: boolean;
  supportsDirection: boolean;
  /** Node "kind" picker (shapes for flowcharts, state types for state diagrams). */
  supportsNodeKinds: boolean;
  /** Arrow/connection type picker (--> -.- ==> etc.). */
  supportsEdgeTypes: boolean;
  /** Edge color/stroke styling. */
  supportsEdgeStyles: boolean;
  /** Subgraphs / composite containers. */
  supportsGroups: boolean;
  /** Pseudo-node start/end anchors (e.g. [*] in state diagrams). */
  hasAnchors: boolean;
  /** Diagram-level default theme/style (e.g. classDef default / linkStyle default). */
  supportsDefaultStyles?: boolean;
  /** Whether individual nodes support custom styling / colors. Defaults to true. */
  supportsNodeStyles?: boolean;
  /** Node internal rows/members (e.g. attributes/methods in class diagrams, fields in ER diagrams). */
  supportsNodeMembers?: boolean;
  /** Whether nodes support external hyperlinks / click actions. Defaults to true. */
  supportsNodeLinks?: boolean;
  /** Whether the diagram supports step autonumbering (e.g. sequence diagrams). */
  supportsAutonumber?: boolean;
  /** Whether subgraphs / composite containers support independent direction override. */
  supportsGroupDirection?: boolean;
  /** Whether diagram supports title editing. Defaults to true. */
  supportsTitle?: boolean;
  /** Whether the diagram supports attached notes (sequence, state, class). */
  supportsNotes?: boolean;
  /** Available placement options for notes in this diagram (e.g. ['left', 'over', 'right']). */
  notePositions?: readonly NotePosition[];
  /** Whether the diagram supports accessibility directives (accTitle, accDescr). */
  supportsAccessibility?: boolean;
  /** Whether the diagram supports reusable classDef styles and class assignments. */
  supportsClassDefs?: boolean;
  /** Whether the diagram supports wrapping messages/elements in control frames (loop, alt, opt, etc.). */
  supportsFrames?: boolean;
  /** Whether composite groups support concurrency dividers (--). */
  supportsConcurrency?: boolean;
}

/** UI vocabulary so components never hard-code diagram-specific nouns. */
export interface DiagramLabels {
  node: string; // "Step" | "State"
  nodes: string;
  edge: string; // "Connection" | "Transition"
  edges: string;
  group: string; // "Group" | "Composite State"
  addNode: string; // "Add Step" | "Add State"
  addGroup: string; // "Add Group" | "Add Composite"
  addChild: string; // "Next Step" | "Next State"
  insertNodeOnEdge: string; // "Insert Step" | "Insert State"
  edgeLabelPlaceholder: string;
  member?: string; // "Row" | "Member"
  members?: string; // "Rows" | "Members"
  addMember?: string; // "Add Row" | "Add Member"
}

export interface NodeMemberCapabilities {
  supportsAttributes: boolean;
  supportsMethods: boolean;
  attributeLabel?: string;
  methodLabel?: string;
}

export interface NodeMembersGroup {
  attributes: string[];
  methods: string[];
}

/** One entry in the node-kind picker (shape or state type). */
export interface NodeKindOption {
  kind: string;
  label: string;
  /**
   * Picker section this entry belongs to (e.g. "Common", "Data & Documents").
   * Absent = single flat section (small drivers render exactly as before).
   */
  group?: string;
  /**
   * Space-separated intent words matched by picker search
   * (e.g. "form fill paper manual"). Absent = label + kind only.
   */
  keywords?: string;
}

/**
 * Start/end anchor API. Anchors are pseudo-nodes ([*]) that exist as separate
 * visuals but share one id; the UI tracks which visual is selected via a
 * 'start' | 'end' kind obtained from the DOM adapter.
 */
export interface AnchorApi<TAst = unknown> {
  // Function-property style (not method syntax) so detached references
  // (e.g. passing `anchors.isAnchor` as a prop) are `this`-safe.
  // Implementations must use arrow functions, never `this`.
  isAnchor: (nodeId: string) => boolean;
  has(ast: TAst, kind: 'start' | 'end', compositeId?: string): boolean;
  /** Create the anchor plus an initial node; returns the created node id. */
  add(ast: TAst, kind: 'start' | 'end', compositeId?: string): string | null;
  connectToEnd(ast: TAst, nodeId: string): void;
  /** Delete the anchor's transitions; kind null removes both directions. */
  delete(ast: TAst, kind: 'start' | 'end' | null, compositeId?: string): void;
}

export interface ConnectionContext {
  insertAfterEdgeId?: string;
  insertAtIndex?: number;
  y?: number;
}

/**
 * The full mutation surface the canvas needs. Core members are required;
 * optional members are gated by DiagramCapabilities.
 */
export interface DiagramMutations<TAst = unknown> {
  // Nodes
  addNode(ast: TAst, label: string): string;
  addChildNode(ast: TAst, parentId: string, label: string): string;
  deleteNode(ast: TAst, nodeId: string): void;
  deleteNodes(ast: TAst, nodeIds: Iterable<string>): void;
  updateNodeLabel(ast: TAst, nodeId: string, label: string): void;
  isNodeTextEditable(ast: TAst, nodeId: string): boolean;
  updateNodeKind(ast: TAst, nodeId: string, kind: string): void;
  updateNodesKind(ast: TAst, nodeIds: Iterable<string>, kind: string): void;

  // Node rows / members (optional — supportsNodeMembers)
  getNodeMemberCapabilities?(ast: TAst, nodeId: string): NodeMemberCapabilities;
  getNodeMembers?(ast: TAst, nodeId: string): NodeMembersGroup;
  setNodeMembers?(
    ast: TAst,
    nodeId: string,
    kind: 'attribute' | 'method',
    members: string[]
  ): void;
  addNodeMember?(
    ast: TAst,
    nodeId: string,
    kind: 'attribute' | 'method',
    rawText?: string,
    afterIndex?: number
  ): void;
  updateNodeMember?(
    ast: TAst,
    nodeId: string,
    kind: 'attribute' | 'method',
    index: number,
    rawText: string
  ): void;
  deleteNodeMember?(
    ast: TAst,
    nodeId: string,
    kind: 'attribute' | 'method',
    index: number
  ): void;

  // Connections
  /** Returns the projected ID of the new edge, or null if no edge was added. */
  connect(ast: TAst, fromId: string, toId: string, context?: ConnectionContext): string | null;
  /**
   * Whether dropping fromId onto toId would create a connection. Pure predicate
   * for blocked-drop hover feedback — connect() itself remains the enforcement
   * point (no-op when illegal). Absent = always allowed.
   */
  canConnect?(ast: TAst, fromId: string, toId: string): boolean;
  deleteEdge(ast: TAst, edgeId: string): void;
  deleteEdges(ast: TAst, edgeIds: Iterable<string>): void;
  updateEdgeLabel(ast: TAst, edgeId: string, label: string): void;
  /** Reverse an edge; returns the (possibly new) edge id. */
  reverseEdge(ast: TAst, edgeId: string): string | null;
  /** Split an edge with a new node; returns the created node id. */
  insertNodeOnEdge(ast: TAst, edgeId: string, label: string): string | null;
  updateEdgeType?(ast: TAst, edgeId: string, type: string, length?: number): void;
  updateEdgesType?(ast: TAst, edgeIds: Iterable<string>, type: string): void;

  // Node styles
  getNodeStyle(ast: TAst, nodeId: string): Record<string, string> | undefined;
  updateNodeStyle(ast: TAst, nodeId: string, styles: Record<string, string> | null): void;
  updateNodesStyle(ast: TAst, nodeIds: Iterable<string>, styles: Record<string, string> | null): void;
  clearNodeStyle(ast: TAst, nodeId: string): void;
  clearNodesStyle(ast: TAst, nodeIds: Iterable<string>): void;

  // Edge styles (optional — supportsEdgeStyles)
  getEdgeStyle?(ast: TAst, edgeId: string): Record<string, string> | undefined;
  updateEdgeStyle?(ast: TAst, edgeId: string, styles: Record<string, string> | null): void;
  updateEdgesStyle?(ast: TAst, edgeIds: Iterable<string>, styles: Record<string, string> | null): void;
  clearEdgeStyle?(ast: TAst, edgeId: string): void;
  clearEdgesStyle?(ast: TAst, edgeIds: Iterable<string>): void;

  // Default diagram styles (optional — supportsDefaultStyles)
  getDefaultStyle?(ast: TAst): Record<string, string> | undefined;
  updateDefaultStyle?(ast: TAst, styles: Record<string, string> | null): void;
  clearDefaultStyle?(ast: TAst): void;
  getDefaultEdgeStyle?(ast: TAst): Record<string, string> | undefined;
  updateDefaultEdgeStyle?(ast: TAst, styles: Record<string, string> | null): void;
  clearDefaultEdgeStyle?(ast: TAst): void;

  // Groups (subgraphs / composite states)
  getGroupStyle(ast: TAst, groupId: string): Record<string, string> | undefined;
  updateGroupStyle(ast: TAst, groupId: string, styles: Record<string, string> | null): void;
  clearGroupStyle(ast: TAst, groupId: string): void;
  /** Create an empty group; returns the group id. */
  createGroup(ast: TAst, label: string): string;
  /** Create a group containing the given nodes; returns the group id. */
  createGroupWithMembers(ast: TAst, label: string, nodeIds: Iterable<string>): string;
  deleteGroup(ast: TAst, groupId: string, deleteMembers: boolean): void;
  renameGroup(ast: TAst, groupId: string, label: string): void;
  moveNodeToGroup(ast: TAst, nodeId: string, groupId: string | null): void;
  moveNodesToGroup(ast: TAst, nodeIds: Iterable<string>, groupId: string | null): void;

  // Clipboard
  duplicateNodes(ast: TAst, nodeIds: Iterable<string>): { nodeIds: string[]; edgeIds: string[] };

  // Diagram-level
  getDirection(ast: TAst): string | undefined;
  setDirection(ast: TAst, direction: string): void;
  getTheme?(ast: TAst): MermaidTheme | undefined;
  setTheme?(ast: TAst, theme: MermaidTheme | null): void;

  // Node links (optional — supportsNodeLinks)
  getNodeLinkDetails?(ast: TAst, nodeId: string): NodeLinkDetails | undefined;
  setNodeLink?(ast: TAst, nodeId: string, link: NodeLinkDetails | null): void;

  // Shape data params (optional — shapes carrying @{ ... } params,
  // e.g. image/img URL, icon/icon name). Null clears the key.
  getNodeShapeParam?(ast: TAst, nodeId: string, key: string): string | undefined;
  setNodeShapeParam?(ast: TAst, nodeId: string, key: string, value: string | null): void;

  // Autonumber (optional — supportsAutonumber)
  isAutonumbered?(ast: TAst): boolean;
  setAutonumbered?(ast: TAst, enabled: boolean): void;

  // Group direction (optional — supportsGroupDirection)
  getGroupDirection?(ast: TAst, groupId: string): string | undefined;
  setGroupDirection?(ast: TAst, groupId: string, direction: string | null | undefined): void;

  // Diagram title (optional — supportsTitle)
  getTitle?(ast: TAst): string | undefined;
  setTitle?(ast: TAst, title: string | null): void;

  // Attached notes (optional — supportsNotes)
  getNotes?(ast: TAst, targetId?: string): DiagramNoteDetails[];
  setNote?(ast: TAst, targetId: string, note: DiagramNoteDetails | null): void;

  // Diagram accessibility (optional — supportsAccessibility)
  getAccessibility?(ast: TAst): DiagramAccessibility | undefined;
  setAccessibility?(ast: TAst, acc: DiagramAccessibility | null): void;

  // Reusable Class Definitions (optional — supportsClassDefs)
  getClassDefs?(ast: TAst): Array<{ name: string; styles: Record<string, string> }>;
  setClassDef?(ast: TAst, name: string, styles: Record<string, string>): void;
  deleteClassDef?(ast: TAst, name: string): void;
  getNodeClasses?(ast: TAst, nodeId: string): string[];
  setNodeClasses?(ast: TAst, nodeId: string, classes: string[]): void;
  toggleNodeClass?(ast: TAst, nodeId: string, className: string): void;

  // Control Frames (optional — supportsFrames)
  wrapMessagesInFrame?(
    ast: TAst,
    messageIds: string[],
    frame: { type: string; label?: string }
  ): void;

  // Concurrency Dividers (optional — supportsConcurrency)
  addConcurrencyDivider?(ast: TAst, compositeStateId: string): void;
  removeConcurrencyDivider?(ast: TAst, compositeStateId: string): boolean;
  getConcurrencyDividerCount?(ast: TAst, compositeStateId: string): number;

  // Start/end anchors (optional — hasAnchors)
  anchors?: AnchorApi<TAst>;
}

/**
 * Maps native mermaid SVG DOM onto view-model ids. Each diagram kind renders
 * different DOM structure (id prefixes, anchor shapes), so matching is a
 * driver concern.
 */
export interface EdgeStrokeContext {
  edge: MermaidEdgeDef;
  paths: readonly SVGGraphicsElement[];
  edges: readonly MermaidEdgeDef[];
  nodes: ReadonlyMap<string, MermaidNodeDef>;
}

export interface SvgDomAdapter {
  /** Prefixes mermaid uses for node element ids, e.g. 'flowchart-'. */
  nodeIdPrefixes: string[];
  /** Optional prefixes mermaid uses for cluster/subgraph element ids. Falls back to nodeIdPrefixes. */
  clusterIdPrefixes?: string[];
  /** Optional custom CSS selector for locating cluster elements. */
  clusterSelector?: string;
  /** Optional custom CSS selector for locating node elements. */
  nodeSelector?: string;
  /** Optional custom CSS selector for locating edge line/path elements. */
  edgeSelector?: string;
  /** Exact edge lookup for renderers that do not expose the authored endpoint IDs. */
  resolveEdgeStroke?(context: EdgeStrokeContext): SVGGraphicsElement | null;
  /** Selectors that locate anchor elements ([*]), if this diagram has them. */
  anchorSelectors?: string;
  /** View-model node id of the anchor pseudo-node ('[*]'), if this diagram has them. */
  anchorNodeId?: string;
  /** True if this element renders a start/end anchor. */
  isAnchorElement?: (el: Element) => boolean;
  /** Derive 'start' | 'end' from an anchor element. */
  getAnchorKind?(el: Element): 'start' | 'end' | null;
  /** Derive the composite/subgraph id from an anchor element if inside a composite, or null/undefined if root */
  getAnchorCompositeId?(el: Element): string | null;
  /**
   * Optional custom resolver to map an SVG element to its view-model node ID.
   * Useful for diagrams like Mindmap where Mermaid SVG DOM uses sequential IDs (node_0, node_1...)
   * rather than authoring IDs.
   */
  resolveNodeId?(el: Element, displayNodes: Map<string, MermaidNodeDef>): string | null;
}

export interface DiagramCanvasHint {
  desktop: string;
  touch: string;
}

export interface DiagramDriver<TAst = unknown> {
  type: SupportedDiagramType;
  displayName: string;
  supportsDirection: boolean;
  canHandle(code: string): boolean;
  parse(code: string): TAst;
  /** Optionally records edge IDs in emitted order when it differs from the projection. */
  serialize(ast: TAst, edgeOrder?: string[]): string;
  createDefault(direction?: string): string;

  /** Structural copy so mutations never touch the committed AST in place. */
  clone(ast: TAst): TAst;
  /** Empty AST used as fallback when parsing fails. */
  createEmpty(): TAst;

  /** Read-only projection to the shared canvas view-model. */
  project(ast: TAst): ViewProjection;

  /**
   * External hyperlink attached to a node via a verbatim-preserved
   * `click`/`link` statement. Edit-mode clicks are reserved for selection,
   * so the UI offers this through an "Open link" affordance instead.
   * Absent = this diagram kind has no openable node links.
   */
  getNodeLink?(ast: TAst, nodeId: string): string | undefined;

  /**
   * Optional diagram-specific affordance hint displayed at the bottom of the canvas.
   * Absent = no hint bar displayed.
   */
  canvasHint?: DiagramCanvasHint;

  capabilities: DiagramCapabilities;
  labels: DiagramLabels;
  /** Options for the node-kind picker (empty when !supportsNodeKinds). */
  nodeKindOptions: NodeKindOption[];
  /**
   * Node-kind values that may not exist on older host renderers. The canvas
   * probes these once per session and hides the unsupported ones from the
   * picker (absent = every option is assumed renderable).
   */
  compatProbeKinds?: string[];

  mutations: DiagramMutations<TAst>;
  dom: SvgDomAdapter;
}

/** A driver can decline an ambiguous edit with a user-facing explanation. */
export class UnsafeVisualEditError extends Error {}
