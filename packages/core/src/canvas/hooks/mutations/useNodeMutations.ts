import { useCallback, useMemo } from 'react';
import { useEditorStore, useShapePreferences } from '../../store/canvasStore';
import { useDiagramAst } from './useDiagramAst';
import { useNodeStyleMutations } from './useNodeStyleMutations';
import { MermaidTheme, DiagramNoteDetails, DiagramAccessibility } from '../../../diagrams/common';
import { NodeLinkDetails } from '../../../diagrams/nodeLinks';

export interface UseNodeMutationsOptions {
  astHook: ReturnType<typeof useDiagramAst>;
  setSelectedNodeId: (id: string | null) => void;
  updateSelectedNodeHalo: (targets?: string | null | Set<string> | string[]) => void;
}

export function useNodeMutations({
  astHook,
  setSelectedNodeId,
  updateSelectedNodeHalo,
}: UseNodeMutationsOptions) {
  const useCanvasStore = useEditorStore();
  const { driver, ast, applyMutation } = astHook;
  const m = driver.mutations;
  const anchors = m.anchors;

  const getSelectedNodeId = () => {
    const ids = useCanvasStore.getState().selectedNodeIds;
    return ids.size === 1 ? Array.from(ids)[0] : null;
  };

  const styleMutations = useNodeStyleMutations({
    driver,
    ast,
    applyMutation,
    getSelectedNodeId,
  });

  const handleSproutNextStep = useCallback(
    (parentId: string) => {
      // Reuse the last applied shape when the driver offers it, so users
      // building e.g. a document flow don't re-pick the shape every sprout.
      const lastKind = useShapePreferences.getState().lastNodeKind;
      const reuseKind =
        lastKind && driver.nodeKindOptions.some((o) => o.kind === lastKind)
          ? lastKind
          : undefined;
      applyMutation((currentAst) => {
        const createdChildId = m.addChildNode(currentAst, parentId, driver.labels.addChild);
        if (reuseKind && createdChildId) {
          m.updateNodesKind(currentAst, [createdChildId], reuseKind);
        }
        if (createdChildId) return () => setSelectedNodeId(createdChildId);
      }, parentId);
    },
    [m, driver, applyMutation, setSelectedNodeId]
  );

  const handleDeleteSelectedNode = useCallback(() => {
    const selectedNodeId = getSelectedNodeId();
    if (!selectedNodeId) return;
    const targetId = selectedNodeId;
    const starKind = useCanvasStore.getState().selectedStarKind;

    // Clear selection immediately
    setSelectedNodeId(null);
    useCanvasStore.getState().setSelectedNodeRect(null);
    useCanvasStore.getState().setActiveNodePopover(null);
    updateSelectedNodeHalo(new Set());
    useCanvasStore.getState().setSelectedStarKind(null);

    if (anchors?.isAnchor(targetId)) {
      applyMutation((a) => {
        const compositeId = targetId.startsWith('[*]:') ? targetId.slice(4) : undefined;
        anchors.delete(a, starKind ?? null, compositeId);
      });
      return;
    }
    applyMutation((a) => {
      m.deleteNode(a, targetId);
    });
  }, [anchors, m, setSelectedNodeId, updateSelectedNodeHalo, applyMutation]);

  const handleUpdateNodeKind = useCallback(
    (kind: string, specificId?: string) => {
      const state = useCanvasStore.getState();
      const targets = specificId
        ? [specificId]
        : state.selectedNodeIds.size > 1
        ? Array.from(state.selectedNodeIds)
        : getSelectedNodeId()
        ? [getSelectedNodeId()!]
        : [];
      if (targets.length === 0) return;
      applyMutation((a) => {
        m.updateNodesKind(a, targets, kind);
      }, specificId || getSelectedNodeId() || undefined);
      useShapePreferences.getState().pushRecentNodeKind(kind);
      useCanvasStore.getState().setActiveNodePopover(null);
    },
    [m, applyMutation]
  );

  const handleBatchUpdateNodeKind = useCallback(
    (kind: string) => {
      const state = useCanvasStore.getState();
      const filtered = Array.from(state.selectedNodeIds).filter(
        (id) => !(anchors && anchors.isAnchor(id))
      );
      if (filtered.length === 0) return;
      applyMutation((a) => {
        m.updateNodesKind(a, filtered, kind);
      });
      useShapePreferences.getState().pushRecentNodeKind(kind);
      useCanvasStore.getState().setActiveMultiPopover(null);
    },
    [anchors, m, applyMutation]
  );

  const handleAddStandaloneStep = useCallback(() => {
    applyMutation((a) => {
      const createdNodeId = m.addNode(a, `New ${driver.labels.node}`);
      if (createdNodeId) return () => setSelectedNodeId(createdNodeId);
    });
  }, [m, driver, applyMutation, setSelectedNodeId]);

  const handleSetNodeMembers = useCallback(
    (nodeId: string, kind: 'attribute' | 'method', members: string[]) => {
      if (!m.setNodeMembers) return;
      applyMutation((a) => {
        m.setNodeMembers!(a, nodeId, kind, members);
      }, nodeId);
    },
    [m, applyMutation]
  );

  const handleAddNodeMember = useCallback(
    (nodeId: string, kind: 'attribute' | 'method', rawText?: string, afterIndex?: number) => {
      if (!m.addNodeMember) return;
      applyMutation((a) => {
        m.addNodeMember!(a, nodeId, kind, rawText, afterIndex);
      }, nodeId);
    },
    [m, applyMutation]
  );

  const handleUpdateNodeMember = useCallback(
    (nodeId: string, kind: 'attribute' | 'method', index: number, rawText: string) => {
      if (!m.updateNodeMember) return;
      applyMutation((a) => {
        m.updateNodeMember!(a, nodeId, kind, index, rawText);
      }, nodeId);
    },
    [m, applyMutation]
  );

  const handleDeleteNodeMember = useCallback(
    (nodeId: string, kind: 'attribute' | 'method', index: number) => {
      if (!m.deleteNodeMember) return;
      applyMutation((a) => {
        m.deleteNodeMember!(a, nodeId, kind, index);
      }, nodeId);
    },
    [m, applyMutation]
  );

  const handleToggleDirection = useCallback(() => {
    if (!driver.capabilities.supportsDirection) return;
    applyMutation((a) => {
      m.setDirection(a, m.getDirection(a) === 'LR' ? 'TD' : 'LR');
    });
  }, [driver, m, applyMutation]);

  const currentTheme = useMemo(() => {
    return m.getTheme ? m.getTheme(ast) : undefined;
  }, [m, ast]);

  const handleSetTheme = useCallback(
    (theme: MermaidTheme | null) => {
      applyMutation((a) => {
        m.setTheme?.(a, theme);
      });
    },
    [m, applyMutation]
  );

  const handleAddStartState = useCallback(
    (compositeId?: string) => {
      if (!anchors) return;
      applyMutation((a) => {
        const createdId = anchors.add(a, 'start', compositeId);
        if (createdId) return () => setSelectedNodeId(createdId);
      });
    },
    [anchors, applyMutation, setSelectedNodeId]
  );

  const handleAddEndState = useCallback(
    (compositeId?: string) => {
      if (!anchors) return;
      applyMutation((a) => {
        const createdId = anchors.add(a, 'end', compositeId);
        if (createdId) return () => setSelectedNodeId(createdId);
      });
    },
    [anchors, applyMutation, setSelectedNodeId]
  );

  const handleConnectToEnd = useCallback(() => {
    const selectedNodeId = getSelectedNodeId();
    if (!selectedNodeId || !anchors) return;
    applyMutation((a) => {
      anchors.connectToEnd(a, selectedNodeId);
    });
  }, [anchors, applyMutation]);

  const handleSetNodeLink = useCallback(
    (nodeId: string, link: NodeLinkDetails | null) => {
      applyMutation((a) => {
        m.setNodeLink?.(a, nodeId, link);
      });
    },
    [m, applyMutation]
  );

  const handleSetNodeShapeParam = useCallback(
    (nodeId: string, key: string, value: string | null) => {
      // Pin for camera: image loads change node size after render.
      applyMutation((a) => {
        m.setNodeShapeParam?.(a, nodeId, key, value);
      }, nodeId);
    },
    [m, applyMutation]
  );

  const getNodeLinkDetails = useCallback(
    (nodeId: string): NodeLinkDetails | undefined => {
      return m.getNodeLinkDetails?.(ast, nodeId);
    },
    [m, ast]
  );

  const isAutonumbered = m.isAutonumbered ? m.isAutonumbered(ast) : false;
  const handleToggleAutonumber = useCallback(() => {
    if (!m.setAutonumbered || !m.isAutonumbered) return;
    applyMutation((a) => {
      m.setAutonumbered?.(a, !m.isAutonumbered?.(a));
    });
  }, [m, applyMutation]);

  const diagramTitle = m.getTitle ? m.getTitle(ast) : undefined;
  const handleSetDiagramTitle = useCallback(
    (title: string | null) => {
      applyMutation((a) => {
        m.setTitle?.(a, title);
      });
    },
    [m, applyMutation]
  );

  const handleSetNote = useCallback(
    (targetId: string, note: DiagramNoteDetails | null) => {
      applyMutation((a) => {
        m.setNote?.(a, targetId, note);
      });
    },
    [m, applyMutation]
  );

  const getNodeNotes = useCallback(
    (targetId: string): DiagramNoteDetails[] => {
      return m.getNotes ? m.getNotes(ast, targetId) : [];
    },
    [m, ast]
  );

  const diagramAccessibility = m.getAccessibility ? m.getAccessibility(ast) : undefined;
  const handleSetAccessibility = useCallback(
    (acc: DiagramAccessibility | null) => {
      applyMutation((a) => {
        m.setAccessibility?.(a, acc);
      });
    },
    [m, applyMutation]
  );

  const handleUpdateDiagramMetadata = useCallback(
    (data: { title: string | null; accessibility: DiagramAccessibility | null }) => {
      applyMutation((a) => {
        m.setTitle?.(a, data.title);
        m.setAccessibility?.(a, data.accessibility);
      });
    },
    [m, applyMutation]
  );

  return {
    handleSproutNextStep,
    handleDeleteSelectedNode,
    handleUpdateNodeKind,
    handleBatchUpdateNodeKind,
    ...styleMutations,
    handleAddStandaloneStep,
    handleSetNodeMembers,
    handleAddNodeMember,
    handleUpdateNodeMember,
    handleDeleteNodeMember,
    handleToggleDirection,
    currentTheme,
    handleSetTheme,
    handleAddStartState,
    handleAddEndState,
    handleConnectToEnd,
    hasStartState: anchors ? anchors.has(ast, 'start') : false,
    hasEndState: anchors ? anchors.has(ast, 'end') : false,
    handleSetNodeLink,
    getNodeLinkDetails,
    handleSetNodeShapeParam,
    isAutonumbered,
    handleToggleAutonumber,
    diagramTitle,
    handleSetDiagramTitle,
    diagramAccessibility,
    handleSetAccessibility,
    handleUpdateDiagramMetadata,
    handleSetNote,
    getNodeNotes,
  };
}
