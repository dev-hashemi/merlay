import { useState, useEffect, type RefObject } from 'react';
import { CursorMode } from '../types';

export interface UseCanvasShortcutsOptions {
  containerRef: RefObject<HTMLDivElement>;
  isEditable?: boolean;
  canEditSource: boolean;
  setCursorMode: (mode: CursorMode) => void;
  handleUndo: () => void;
  handleRedo: () => void;
  handleSelectAll: () => void;
  handleDuplicateSelected: () => void;
  handleCopySelected: () => void;
  handlePasteSelected: () => void;
  handleBatchDeleteSelected: () => void;
  clearSelection: () => void;
  hasActivePopovers: boolean;
  clearActivePopovers: () => void;
  hasSelectedElements: boolean;
  canCopy: boolean;
  handleFitView?: () => void;
  onToggleFullscreen?: () => void;
}

export function useCanvasShortcuts({
  containerRef,
  isEditable = true,
  canEditSource,
  setCursorMode,
  handleUndo,
  handleRedo,
  handleSelectAll,
  handleDuplicateSelected,
  handleCopySelected,
  handlePasteSelected,
  handleBatchDeleteSelected,
  clearSelection,
  hasActivePopovers,
  clearActivePopovers,
  hasSelectedElements,
  canCopy,
  handleFitView,
  onToggleFullscreen,
}: UseCanvasShortcutsOptions) {
  const [isSpacePressed, setIsSpacePressed] = useState<boolean>(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || (e.target as Element).closest('input, textarea, select, [contenteditable]')) return;

      // Spacebar hold to temporarily activate hand pan
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setIsSpacePressed(true);
        return;
      }

      // Hotkey V: Select Mode
      if ((e.key === 'v' || e.key === 'V') && !e.ctrlKey && !e.metaKey) {
        setCursorMode('select');
        return;
      }

      // Hotkey H: Hand Mode
      if ((e.key === 'h' || e.key === 'H') && !e.ctrlKey && !e.metaKey) {
        setCursorMode('hand');
        return;
      }

      // Hotkey Ctrl+Z (Undo)
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'z' || e.key === 'Z')) {
        if (!canEditSource) return;
        e.preventDefault();
        handleUndo();
        return;
      }

      // Hotkey Ctrl+Shift+Z or Ctrl+Y (Redo)
      if (
        (e.ctrlKey || e.metaKey) &&
        ((e.shiftKey && (e.key === 'z' || e.key === 'Z')) || e.key === 'y' || e.key === 'Y')
      ) {
        if (!canEditSource) return;
        e.preventDefault();
        handleRedo();
        return;
      }

      // Hotkey Ctrl+A (Select All)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) {
        if (!isEditable) return;
        e.preventDefault();
        handleSelectAll();
        return;
      }

      // Hotkey Ctrl+D (Duplicate Selected)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'd' || e.key === 'D')) {
        if (!isEditable) return;
        e.preventDefault();
        handleDuplicateSelected();
        return;
      }

      // Hotkey Ctrl+C (Copy Selected)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'C')) {
        if (!isEditable) return;
        if (canCopy) {
          e.preventDefault();
          handleCopySelected();
          return;
        }
      }

      // Hotkey Ctrl+V (Paste Selected)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'v' || e.key === 'V')) {
        if (!isEditable) return;
        e.preventDefault();
        handlePasteSelected();
        return;
      }

      // Escape: Dismiss popovers or clear selection
      if (e.key === 'Escape') {
        if (hasActivePopovers) {
          clearActivePopovers();
        } else if (hasSelectedElements) {
          clearSelection();
        }
        return;
      }

      // Delete / Backspace: Delete selected elements
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!isEditable) return;
        if (hasSelectedElements) {
          e.preventDefault();
          handleBatchDeleteSelected();
        }
        return;
      }

      // Hotkey Shift+1 or Ctrl+0 (Fit View)
      if (
        ((e.shiftKey && e.key === '!') || ((e.ctrlKey || e.metaKey) && e.key === '0')) &&
        handleFitView
      ) {
        e.preventDefault();
        handleFitView();
        return;
      }

      // Hotkey Shift+F (Toggle Fullscreen)
      if (
        e.shiftKey &&
        (e.key === 'f' || e.key === 'F') &&
        !e.ctrlKey &&
        !e.metaKey &&
        onToggleFullscreen
      ) {
        e.preventDefault();
        onToggleFullscreen();
        return;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpacePressed(false);
      }
    };

    const releaseSpace = () => setIsSpacePressed(false);
    container.addEventListener('focusout', releaseSpace);
    container.addEventListener('keydown', handleKeyDown);
    container.addEventListener('keyup', handleKeyUp);
    return () => {
      container.removeEventListener('focusout', releaseSpace);
      container.removeEventListener('keydown', handleKeyDown);
      container.removeEventListener('keyup', handleKeyUp);
    };
  }, [
    containerRef,
    isEditable,
    canEditSource,
    setCursorMode,
    handleUndo,
    handleRedo,
    handleSelectAll,
    handleDuplicateSelected,
    handleCopySelected,
    handlePasteSelected,
    handleBatchDeleteSelected,
    clearSelection,
    hasActivePopovers,
    clearActivePopovers,
    hasSelectedElements,
    canCopy,
    handleFitView,
    onToggleFullscreen,
  ]);

  return {
    isSpacePressed,
  };
}
