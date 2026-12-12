/**
 * Native Mermaid View with Direct Structural Manipulation Overlay
 * Renders Obsidian's exact native Mermaid SVG (100% parity, zero layout simulation)
 * with direct-manipulation node sprouting, drag-to-connect, inline label editing, and camera stabilization.
 * All diagram-specific behavior comes from the DiagramDriver — no type branching here.
 */

import React, { useRef, useState, useCallback, useMemo, useEffect } from 'react';
import { detectDiagramType, isDiagramSupported } from '../diagrams/registry';
import { CursorMode, NativeMermaidViewProps } from './types';
import { useHistory } from './useHistory';
import { applyDropTargetHalo } from './renderer/selectionHalo';

import { useCanvasCamera } from './hooks/useCanvasCamera';
import { useCanvasSelection } from './hooks/useCanvasSelection';
import { useMarqueeSelection } from './hooks/useMarqueeSelection';
import { useInlineEditing } from './hooks/useInlineEditing';
import { useDiagramAst } from './hooks/mutations/useDiagramAst';
import { useDiagramMutations } from './hooks/useDiagramMutations';
import { useCanvasShortcuts } from './hooks/useCanvasShortcuts';
import { useCanvasMouseInteractions } from './hooks/useCanvasMouseInteractions';
import { useCanvasRenderer } from './hooks/useCanvasRenderer';
import { useNodeMemberEditing } from './hooks/useNodeMemberEditing';
import { useDiagramHistorySync } from './hooks/useDiagramHistorySync';

import { CanvasTopBar } from './components/CanvasTopBar';
import { CanvasOverlays } from './components/CanvasOverlays';
import { SelectionMarquee } from './components/SelectionMarquee';
import { SyntaxDrawer } from './components/SyntaxDrawer';
import { CanvasStoreContext, createCanvasStore, useEditorStore, useShapePreferences } from './store/canvasStore';
import { probeUnsupportedKinds } from '../diagrams/shapeCompat';

export type { NativeMermaidViewProps };

export const NativeMermaidView: React.FC<NativeMermaidViewProps> = (props) => {
  const [store] = useState(createCanvasStore);
  return (
    <CanvasStoreContext.Provider value={store}>
      <MermaidCanvas {...props} />
    </CanvasStoreContext.Provider>
  );
};

const MermaidCanvas: React.FC<NativeMermaidViewProps> = ({
  host,
  initialCode,
  onCodeChange,
  isFullscreen: externalIsFullscreen,
  onToggleFullscreen,
}) => {
  const useCanvasStore = useEditorStore();
  const [code, setCode] = useState<string>(
    initialCode || 'flowchart LR\n    A["Start"] --> B["Process"]\n    B --> C["End"]'
  );
  const diagramType = useMemo<ReturnType<typeof detectDiagramType>>(
    () => detectDiagramType(code),
    [code]
  );

  const [isFullscreen, setIsFullscreen] = useState<boolean>(externalIsFullscreen ?? false);

  const handleToggleFullscreen = onToggleFullscreen
    ? () => {
        onToggleFullscreen();
        setIsFullscreen((prev) => !prev);
      }
    : undefined;

  // History Stack
  const history = useHistory(code);

  // Primary Canvas DOM Refs
  const containerRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const svgMountRef = useRef<HTMLDivElement>(null);

  // 1. Camera & Viewport
  const {
    zoom,
    pan,
    isPanning,
    zoomRef,
    getLocalRect,
    getLocalPoint,
    pinNodeForCamera,
    pinConnectionForCamera,
    cameraRevision,
    stabilizeCamera,
    handleWheel,
    handleFitView,
    startPan,
    updatePan,
    endPan,
    startPinch,
    updatePinch,
    endPinch,
    pinchRef,
  } = useCanvasCamera({ code, containerRef, worldRef, svgMountRef });

  // Active touch pointers for pinch-zoom. Single-pointer gestures keep flowing
  // to the pointer-interaction hook; the moment a second finger lands, the
  // in-progress single gesture is cancelled and the pair drives the camera.
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(
    new Map()
  );

  const pinchStats = (
    points: Map<number, { x: number; y: number }>
  ): { dist: number; midX: number; midY: number } => {
    const [p1, p2] = Array.from(points.values());
    return {
      dist: Math.hypot(p2.x - p1.x, p2.y - p1.y),
      midX: (p1.x + p2.x) / 2,
      midY: (p1.y + p2.y) / 2,
    };
  };

  // 2. AST State & Driver Projections (single active AST owned by the driver)
  const astHook = useDiagramAst({
    code,
    setCode,
    onCodeChange,
    host,
    cameraRevision,
    pushHistoryState: history.pushState,
    diagramType,
    pinNodeForCamera,
    pinConnectionForCamera,
  });
  const driver = astHook.driver;
  const isEditable = driver.capabilities.editable !== false;
  // Keep the source editable while a partially typed header disables the visual tools.
  const canEditSource = isEditable || !initialCode || isDiagramSupported(detectDiagramType(initialCode));

  // Probe version-gated shapes (e.g. person/bucket/console/browser need
  // mermaid ≥11.17.0) against the host renderer once per session. Unsupported
  // kinds are hidden from the shape picker so they can't break the diagram
  // with "No such shape" on older hosts (Obsidian's bundled Mermaid lags npm).
  useEffect(() => {
    const gated = driver.compatProbeKinds;
    if (!gated || gated.length === 0) return;
    const state = useShapePreferences.getState();
    if (state.shapeCompatProbed) return;
    let cancelled = false;
    probeUnsupportedKinds(host.renderMermaid, gated).then((unsupported) => {
      if (!cancelled) useShapePreferences.getState().setShapeCompatResult(unsupported);
    });
    return () => {
      cancelled = true;
    };
  }, [driver, host]);
  // Touch devices get tap/double-tap/long-press copy and gestures (no hover).
  const isCoarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;

  // 3. Selection & Halos
  const selection = useCanvasSelection({
    svgMountRef,
    getLocalRect,
    displayDirection: astHook.displayDirection,
  });

  // 4. Diagram Mutations (driver-dispatched via Zustand)
  const mutations = useDiagramMutations({
    astHook,
    updateSelectedNodeHalo: selection.updateSelectedNodeHalo,
    updateSelectedEdgeHalo: selection.updateSelectedEdgeHalo,
  });

  // 5. Marquee Selection
  const marquee = useMarqueeSelection({
    worldRef,
    svgMountRef,
    zoomRef,
    getLocalRect,
    onSelectionChange: (nodes, edges) => {
      if (!nodes.has('[*]')) {
        useCanvasStore.getState().setSelectedStarKind(null);
      }
      selection.setSelectedNodeIds(nodes);
      selection.setSelectedEdgeIds(edges);
      selection.updateSelectedNodeHalo(nodes);
      selection.updateSelectedEdgeHalo(edges);
    },
    selectedNodeIdsRef: selection.selectedNodeIdsRef,
    selectedEdgeIdsRef: selection.selectedEdgeIdsRef,
  });

  // 6. Inline Text Editing
  const inlineEditing = useInlineEditing({
    displayNodes: mutations.displayNodes,
    displayEdges: mutations.displayEdges,
    displaySubgraphs: mutations.displaySubgraphs,
    getLocalRect,
    onCommitNodeLabel: (nodeId, newLabel) => {
      mutations.applyMutation(
        (a) => {
          driver.mutations.updateNodeLabel(a, nodeId, newLabel);
        },
        nodeId
      );
    },
    onCommitEdgeLabel: mutations.handleUpdateEdgeLabel,
    onCommitSubgraphLabel: mutations.handleRenameSubgraph,
    onClearOtherSelections: selection.isolateSelection,
    onCommitMemberSection: (nodeId, kind, lines) => {
      mutations.handleSetNodeMembers(nodeId, kind, lines);
    },
  });

  // 7. Viewport Modes & State
  const cursorMode = useCanvasStore((s) => s.cursorMode);
  const setCursorMode = useCallback((mode: CursorMode) => {
    useCanvasStore.getState().setCursorMode(mode);
  }, []);
  const showCodeDrawer = useCanvasStore((s) => s.showCodeDrawer);
  const setShowCodeDrawer = useCallback((show: boolean | ((prev: boolean) => boolean)) => {
    useCanvasStore.getState().setShowCodeDrawer(show);
  }, []);

  // 8. Member and Node Editing Coordination
  const {
    handleAddNodeAttribute,
    handleAddNodeMethod,
    handleStartEditingNode,
  } = useNodeMemberEditing({
    driver,
    ast: astHook.ast,
    isEditable,
    getLocalRect,
    svgMountRef,
    startEditingNode: inlineEditing.startEditingNode,
    startEditingMemberSection: inlineEditing.startEditingMemberSection,
  });

  const canRenameSelectedNode = selection.selectedNodeId
    ? driver.mutations.isNodeTextEditable(astHook.ast, selection.selectedNodeId)
    : false;

  // 9. History and File Switch Sync
  const {
    handleUndo,
    handleRedo,
    resetTransientUiState,
  } = useDiagramHistorySync({
    initialCode,
    code,
    setCode,
    onCodeChange,
    showCodeDrawer,
    pushHistoryState: history.pushState,
    undoHistory: history.undo,
    redoHistory: history.redo,
    resetHistory: history.reset,
    setSyntaxError: mutations.setSyntaxError,
    cancelVisualEdits: astHook.cancelVisualEdits,
    updateSelectedNodeHalo: selection.updateSelectedNodeHalo,
    updateSelectedEdgeHalo: selection.updateSelectedEdgeHalo,
    svgMountRef,
  });

  const handleSelectAll = useCallback(() => {
    if (!isEditable) {
      if (svgMountRef.current) {
        const selectables = svgMountRef.current.querySelectorAll(
          '.node, .actor, .task, .section, .cluster, g[id]:not(#defs):not(.grid):not([id*="arrowhead"]), .label'
        );
        selectables.forEach((el) => el.classList.add('mermaid-view-highlight'));
      }
      return;
    }
    const anchors = driver.mutations.anchors;
    const allNodeIds = new Set(
      Array.from(mutations.displayNodes.keys()).filter(
        (id) => !(anchors && anchors.isAnchor(id))
      )
    );
    const allEdgeIds = new Set(mutations.displayEdges.map((e) => e.id));
    useCanvasStore.getState().setSelectedStarKind(null);
    selection.selectedNodeIdsRef.current = allNodeIds;
    selection.selectedEdgeIdsRef.current = allEdgeIds;
    selection.setSelectedNodeIds(allNodeIds);
    selection.setSelectedEdgeIds(allEdgeIds);
    selection.setSelectedSubgraphId(null);
    selection.setSelectedNodeRect(null);
    selection.setSelectedEdgePos(null);
    selection.setSelectedSubgraphRect(null);
    selection.setActiveSubgraphPopover(null);
    selection.updateSelectedNodeHalo(allNodeIds);
    selection.updateSelectedEdgeHalo(allEdgeIds);
  }, [isEditable, driver, mutations.displayNodes, mutations.displayEdges, selection]);

  // 10. Keyboard Shortcuts
  const hasActivePopovers = !!(
    selection.activeNodePopover ||
    selection.activeEdgePopover ||
    selection.activeMultiPopover ||
    selection.activeSubgraphPopover
  );
  const hasSelectedElements =
    selection.selectedNodeIds.size > 0 ||
    selection.selectedEdgeIds.size > 0 ||
    !!selection.selectedSubgraphId;

  const { isSpacePressed } = useCanvasShortcuts({
    containerRef,
    isEditable,
    canEditSource,
    setCursorMode,
    handleUndo,
    handleRedo,
    handleSelectAll,
    handleDuplicateSelected: mutations.handleDuplicateSelected,
    handleCopySelected: mutations.handleCopySelected,
    handlePasteSelected: mutations.handlePasteSelected,
    handleBatchDeleteSelected: mutations.handleBatchDeleteSelected,
    clearSelection: () => {
      selection.clearSelection();
      if (svgMountRef.current) {
        svgMountRef.current
          .querySelectorAll('.mermaid-view-highlight')
          .forEach((el) => el.classList.remove('mermaid-view-highlight'));
      }
    },
    hasActivePopovers,
    clearActivePopovers: () => {
      selection.setActiveNodePopover(null);
      selection.setActiveEdgePopover(null);
      selection.setActiveMultiPopover(null);
      selection.setActiveSubgraphPopover(null);
    },
    hasSelectedElements,
    canCopy: selection.selectedNodeIds.size > 0,
    handleFitView,
    onToggleFullscreen: handleToggleFullscreen,
  });

  // 11. Mouse Interactions (Panning, Connecting, Hover)
  const mouse = useCanvasMouseInteractions({
    worldRef,
    svgMountRef,
    getLocalRect,
    zoom,
    cursorMode,
    isSpacePressed,
    isPanning,
    startPan,
    updatePan,
    endPan,
    marquee,
    displayNodes: mutations.displayNodes,
    displayEdges: mutations.displayEdges,
    displaySubgraphs: mutations.displaySubgraphs,
    driver,
    ast: mutations.ast,
    applyMutation: mutations.applyMutation,
    applyDragConnection: astHook.applyDragConnection,
    setSelectedNodeId: selection.setSelectedNodeId,
  });

  // 12. Mermaid Native SVG Mount & Renderer
  useCanvasRenderer({
    renderMermaid: host.renderMermaid,
    code,
    driver,
    svgMountRef,
    displayNodes: mutations.displayNodes,
    displayEdges: mutations.displayEdges,
    displaySubgraphs: mutations.displaySubgraphs,
    getLocalRect,
    getLocalPoint,
    updateSelectedNodeHalo: selection.updateSelectedNodeHalo,
    updateSelectedEdgeHalo: selection.updateSelectedEdgeHalo,
    updateSelectedNodeRect: selection.updateSelectedNodeRect,
    inlineEditing,
    handleStartEditingNode,
    stabilizeCamera,
    pendingConnectionCue: astHook.pendingConnectionCue,
    validatedRender: astHook.validatedRender,
    setSyntaxError: mutations.setSyntaxError,
    onInitialRender: handleFitView,
  });

  // 13. Drop-target highlight while drag-connecting (red when the driver refuses)
  const connectingSourceId = useCanvasStore((s) => s.connectingSourceId);
  const connectingTargetId = useCanvasStore((s) => s.connectingTargetId);
  const connectBlocked = useCanvasStore((s) => s.connectBlocked);
  useEffect(() => {
    applyDropTargetHalo(
      svgMountRef.current,
      connectingTargetId,
      connectingSourceId,
      connectBlocked
    );
    if (!connectingSourceId && !connectingTargetId && svgMountRef.current) {
      // Ensure stale drop-target classes are cleared when drag ends.
      svgMountRef.current
        .querySelectorAll('.mermaid-drop-target-halo')
        .forEach((el) => el.remove());
      svgMountRef.current.querySelectorAll('.mermaid-drop-target').forEach((el) => {
        el.classList.remove('mermaid-drop-target');
      });
      svgMountRef.current.querySelectorAll('.mermaid-drop-blocked').forEach((el) => {
        el.classList.remove('mermaid-drop-blocked');
      });
    }
  }, [connectingSourceId, connectingTargetId, connectBlocked, svgMountRef, code]);

  // 14. Theme switch synchronization (host theme event)
  useEffect(() => {
    const onThemeChange = () => {
      selection.updateSelectedNodeHalo(selection.selectedNodeIdsRef.current);
      selection.updateSelectedEdgeHalo(selection.selectedEdgeIdsRef.current);
      selection.updateSelectedNodeRect();
    };
    const unsubscribe = host.subscribeTheme(onThemeChange);
    return () => {
      unsubscribe();
    };
  }, [host, selection]);

  return (
    <div
      className={`mermaid-native-editor-root is-mode-${cursorMode} ${
        isPanning ? 'is-panning' : ''
      } ${isSpacePressed ? 'is-space-held' : ''} ${!isEditable ? 'is-view-only' : ''} ${
        mouse.connectingSourceId ? 'is-connecting' : ''
      } ${connectBlocked ? 'is-drop-blocked' : ''}`}
      ref={containerRef}
      tabIndex={-1}
      onClickCapture={(event) => {
        if (!(event.target as Element).closest('button, input, textarea, select, [contenteditable], .nodrag')) {
          event.currentTarget.focus({ preventScroll: true });
        }
      }}
      onWheel={handleWheel}
      onPointerDown={(e) => {
        activePointersRef.current.set(e.pointerId, {
          x: e.clientX,
          y: e.clientY,
        });
        if (activePointersRef.current.size === 2) {
          // Second finger lands: abort the single-pointer gesture and pinch.
          mouse.handlePointerCancel();
          const s = pinchStats(activePointersRef.current);
          startPinch(s.dist, s.midX, s.midY);
          return;
        }
        mouse.handlePointerDown(e);
      }}
      onPointerMove={(e) => {
        if (activePointersRef.current.has(e.pointerId)) {
          activePointersRef.current.set(e.pointerId, {
            x: e.clientX,
            y: e.clientY,
          });
        }
        if (activePointersRef.current.size >= 2) {
          const s = pinchStats(activePointersRef.current);
          updatePinch(s.dist, s.midX, s.midY);
          return;
        }
        // Lazy pointer capture: capture finger drags only once movement exceeds
        // the click threshold so that taps pass through as native clicks to shapes.
        // Mouse pointers do not use pointer capture so native clicks and hit-testing pass through.
        if (
          e.pointerType !== 'mouse' &&
          !e.currentTarget.hasPointerCapture?.(e.pointerId)
        ) {
          const start = activePointersRef.current.get(e.pointerId);
          if (
            start &&
            Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4
          ) {
            try {
              e.currentTarget.setPointerCapture?.(e.pointerId);
            } catch {
              /* ignore */
            }
          }
        }
        mouse.handlePointerMove(e);
      }}
      onPointerUp={(e) => {
        activePointersRef.current.delete(e.pointerId);
        try {
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture?.(e.pointerId);
          }
        } catch {
          /* ignore */
        }
        if (pinchRef.current) {
          // Pinch just ended: the released finger's gesture was already
          // cancelled at pinch start, so there is nothing to commit.
          if (activePointersRef.current.size === 0) endPinch();
          return;
        }
        mouse.handlePointerUp(e);
      }}
      onPointerCancel={(e) => {
        activePointersRef.current.delete(e.pointerId);
        try {
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture?.(e.pointerId);
          }
        } catch {
          /* ignore */
        }
        endPinch();
        mouse.handlePointerCancel();
      }}
      onPointerLeave={() => {
        if (!mouse.connectingSourceId) {
          useCanvasStore.getState().setHoveredNode(null, null, null);
        } else {
          useCanvasStore.getState().setConnectingTargetId(null);
        }
      }}
      onDoubleClick={(e) => {
        if (
          e.target === containerRef.current ||
          e.target === worldRef.current ||
          (e.target as HTMLElement).classList?.contains('mermaid-native-world') ||
          (e.target as Element).tagName === 'svg'
        ) {
          handleFitView();
        }
      }}
      onClick={(e) => {
        if (marquee.isMarqueeActiveRef.current) return;
        const target = e.target as HTMLElement | SVGElement | null;
        if (
          target &&
          target.closest?.(
            '[data-mermaid-node-id], [data-mermaid-edge-id], [data-mermaid-subgraph-id], .nodrag, .mermaid-tool-btn, .mermaid-popover'
          )
        ) {
          return;
        }
        resetTransientUiState();
      }}
    >
      {/* Top Controls Bar */}
      <CanvasTopBar
        driver={driver}
        cursorMode={cursorMode}
        onSetCursorMode={setCursorMode}
        onAddStep={mutations.handleAddStandaloneStep}
        onAddStart={mutations.handleAddStartState}
        onAddEnd={mutations.handleAddEndState}
        canAddStart={!mutations.hasStartState}
        canAddEnd={!mutations.hasEndState}
        onAddGroup={mutations.handleAddGroup}
        direction={mutations.displayDirection}
        onToggleDirection={mutations.handleToggleDirection}
        onFitView={handleFitView}
        showCodeDrawer={showCodeDrawer}
        onToggleCodeDrawer={() => setShowCodeDrawer(!showCodeDrawer)}
        canUndo={history.canUndo}
        canRedo={history.canRedo}
        onUndo={handleUndo}
        onRedo={handleRedo}
        isFullscreen={isFullscreen}
        onToggleFullscreen={handleToggleFullscreen}
        svgMountRef={svgMountRef}
        renderMermaid={host.renderMermaid}
        code={code}
        notify={host.notify}
        theme={mutations.currentTheme}
        onSetTheme={mutations.handleSetTheme}
        isAutonumbered={mutations.isAutonumbered}
        onToggleAutonumber={mutations.handleToggleAutonumber}
        title={driver.capabilities.supportsTitle !== false ? mutations.diagramTitle : undefined}
        accessibility={driver.capabilities.supportsAccessibility !== false ? mutations.diagramAccessibility : undefined}
        onUpdateMetadata={mutations.handleUpdateDiagramMetadata}
      />

      {/* Interactive World Canvas */}
      <div
        className="mermaid-native-world"
        ref={worldRef}
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: '0 0',
        }}
      >
        {/* Native Mermaid SVG Output */}
        {/* Fixed id is a pure CSS hook: `#merlay-svg-mount`-scoped rules
            outrank Mermaid's `#<render-id>`-scoped theme without !important.
            It may repeat across diagram views; nothing queries it by id. */}
        <div className="mermaid-native-svg-mount mermaid" id="merlay-svg-mount" ref={svgMountRef} />

        {/* Interactive Overlay Layer (full editing overlays for editable diagrams, marquee only for view-only) */}
        {isEditable ? (
          <CanvasOverlays
            mouse={mouse}
            marquee={marquee}
            selection={selection}
            mutations={mutations}
            inlineEditing={inlineEditing}
            cursorMode={cursorMode}
            isSpacePressed={isSpacePressed}
            canRenameSelectedNode={canRenameSelectedNode}
            svgMountRef={svgMountRef}
            handleStartEditingNode={handleStartEditingNode}
            onAddNodeAttribute={handleAddNodeAttribute}
            onAddNodeMethod={handleAddNodeMethod}
          />
        ) : (
          <div className="mermaid-native-overlay">
            <SelectionMarquee box={marquee.selectionBox} />
          </div>
        )}
      </div>

      {/* Diagram Affordance Guide (polymorphic per driver) */}
      {astHook.isValidating ? (
        <div className="mermaid-canvas-hint-bar nodrag" role="status">Checking visual edit…</div>
      ) : isEditable && driver.canvasHint && (
        <div className="mermaid-canvas-hint-bar nodrag">
          <span>
            💡 <strong>Tip:</strong>{' '}
            {isCoarsePointer ? driver.canvasHint.touch : driver.canvasHint.desktop}
          </span>
        </div>
      )}

      {/* Unsupported Diagram View-Only Banner */}
      {!isEditable && (
        <div className="mermaid-canvas-hint-bar mermaid-view-only-banner nodrag">
          <span>ℹ️ Editing <strong>{driver.displayName}</strong> diagrams is not yet supported &bull; View mode only (pan, zoom, and highlight available)</span>
        </div>
      )}

      {/* Slide-out Mermaid Code Syntax Drawer */}
      <SyntaxDrawer
        isOpen={showCodeDrawer}
        code={code}
        syntaxError={mutations.syntaxError}
        readOnly={!canEditSource}
        onClose={() => setShowCodeDrawer(false)}
        onChangeCode={(newCode) => {
          if (!canEditSource) return;
          astHook.cancelVisualEdits();
          setCode(newCode);
          onCodeChange(newCode, code);
        }}
      />
    </div>
  );
};
