/**
 * Serializer: Converts MermaidSequenceAST into clean, normalized Mermaid sequenceDiagram syntax
 */

import {
  MermaidSequenceAST,
  SequenceArrowType,
  SequenceBoxDef,
  SequenceParticipantDef,
} from './types';
import { SEQUENCE_ARROWS } from './lineParsers';
import { emitFrontmatter, emitDirectives } from '../common/diagramHeader';

export function arrowToToken(arrow: SequenceArrowType): string {
  return SEQUENCE_ARROWS.find(entry => entry.type === arrow)?.token ?? '->>';
}

export function escapeParticipantId(id: string): string {
  if (id.includes(' ') || /[^a-zA-Z0-9_\-.]/.test(id)) {
    const stripped = id.replace(/^["']|["']$/g, '').replace(/\\"/g, '"');
    return `"${stripped}"`;
  }
  return id;
}

export function formatParticipant(p: SequenceParticipantDef): string {
  const keyword = p.kind === 'actor' ? 'actor' : 'participant';
  if (p.label && p.label !== p.id) {
    // In Mermaid sequence diagrams, the description after "as " is verbatim text.
    // It must not be artificially wrapped in quotes or backslash-escaped.
    return `${keyword} ${escapeParticipantId(p.id)} as ${p.label}`;
  }
  return `${keyword} ${escapeParticipantId(p.id)}`;
}

function escapeBoxLabel(label: string, wasQuoted?: boolean): string {
  if (!label) return '';
  if (wasQuoted) {
    return `"${label.replace(/"/g, '\\"')}"`;
  }
  return label;
}

export function serializeMermaidSequenceDiagram(ast: MermaidSequenceAST): string {
  const lines: string[] = [];

  // 1. Frontmatter (shared YAML block, same as every diagram kind)
  emitFrontmatter(lines, ast.frontmatter);

  // 1b. Leading directives (%%{init: ...}%%)
  const initDirectives = (ast.directives || []).filter((d) => d.trim().startsWith('%%{'));
  const bodyDirectives = (ast.directives || []).filter((d) => !d.trim().startsWith('%%{'));
  emitDirectives(lines, initDirectives);

  // 2. Header
  lines.push('sequenceDiagram');

  // 3. Autonumber
  if (ast.autonumber) {
    lines.push(ast.autonumberParams ? `    autonumber ${ast.autonumberParams}` : '    autonumber');
  }

  // 4. Directives (accTitle, accDescr, title)
  if (bodyDirectives.length > 0) {
    for (const d of bodyDirectives) {
      lines.push(`    ${d.trim()}`);
    }
  }

  // 5. Boxes and Participant Declarations
  const emittedBoxes = new Set<string>();
  function emitBox(box: SequenceBoxDef) {
    emittedBoxes.add(box.id);
    const colorPart = box.color ? ` ${box.color}` : '';
    const labelPart = box.label ? ` ${escapeBoxLabel(box.label, box.wasQuoted)}` : '';
    lines.push(`    box${colorPart}${labelPart}`);
    for (const pid of box.participantIds) {
      const p = ast.participants.get(pid);
      if (p) {
        lines.push(`        ${formatParticipant(p)}`);
      }
    }
    lines.push('    end');
  }

  // Declarations precede all messages. Declare earlier implicit participants
  // too, so adding a label to B in A->>B cannot move B to the left of A.
  const pending: string[] = [];
  for (const p of ast.participants.values()) {
    // A box occupies the position of its first participant, interleaved
    // with top-level declarations in first-appearance order.
    const box = p.boxId && ast.boxes.get(p.boxId);
    if (box) {
      if (!emittedBoxes.has(box.id)) {
        lines.push(...pending);
        pending.length = 0;
        emitBox(box);
      }
      continue;
    }
    pending.push(`    ${formatParticipant(p)}`);
    if (p.explicit || p.kind === 'actor' || (p.label && p.label !== p.id)) {
      lines.push(...pending);
      pending.length = 0;
    }
  }

  for (const box of ast.boxes.values()) {
    if (!emittedBoxes.has(box.id)) emitBox(box);
  }

  // 6. Timeline Items (Messages, Notes, Control Blocks, Activations, Comments)
  let blockDepth = 0;

  for (const item of ast.timeline) {
    if (item.type === 'message') {
      const m = item.message;
      // Skip if either endpoint was deleted
      if (!ast.participants.has(m.from) || !ast.participants.has(m.to)) {
        continue;
      }
      const arrowToken = arrowToToken(m.arrow);
      const targetAct = m.activateTarget ? '+' : '';
      const senderDeact = m.deactivateSender ? '-' : '';
      const arrowWithAct = `${arrowToken}${targetAct}${senderDeact}`;
      const labelPart = m.label ? `: ${m.label}` : '';
      const indent = '    ' + '    '.repeat(blockDepth);
      lines.push(
        `${indent}${escapeParticipantId(m.from)}${arrowWithAct}${escapeParticipantId(m.to)}${labelPart}`
      );
    } else if (item.type === 'raw') {
      const text = item.text.trim();
      if (/^end\b/i.test(text)) {
        blockDepth = Math.max(0, blockDepth - 1);
        const indent = '    ' + '    '.repeat(blockDepth);
        lines.push(`${indent}${text}`);
      } else if (/^(else|and|option)\b/i.test(text)) {
        const parentDepth = Math.max(0, blockDepth - 1);
        const indent = '    ' + '    '.repeat(parentDepth);
        lines.push(`${indent}${text}`);
      } else if (/^(loop|alt|opt|par|critical|break|rect)\b/i.test(text)) {
        const indent = '    ' + '    '.repeat(blockDepth);
        lines.push(`${indent}${text}`);
        blockDepth++;
      } else {
        const indent = '    ' + '    '.repeat(blockDepth);
        lines.push(`${indent}${text}`);
      }
    }
  }

  return lines.join('\n') + '\n';
}
