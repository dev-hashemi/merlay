/**
 * Parser for interaction and metadata raw statements (click, accTitle, accDescr, title).
 * Preserved verbatim so visual edits never corrupt or drop hand-written code.
 */

import { Token } from './lexer';
import { MermaidFlowchartAST } from './types';

export function tryConsumeRawStatement(
  tokens: readonly Token[],
  cursor: number,
  inputLines: readonly string[],
  ast: MermaidFlowchartAST
): number | null {
  const tok = tokens[cursor];
  if (!tok || tok.type !== 'IDENTIFIER') return null;

  const first = tok.value;
  const isClick = /^click$/i.test(first);
  const isMeta =
    /^(accTitle|accDescr|title)$/i.test(first) ||
    /^acc(Title|Descr)/i.test(first);
  if (!isClick && !isMeta) return null;

  const lineNo = tok.line;
  const srcTrim = (inputLines[lineNo - 1] ?? '').trim();
  // Multiline accDescr { ... } block: the lexer drops the bare `{`, so
  // detect it from the source line before the token-count guard below.
  const isAccDescrBlock =
    /^accDescr\s*\{/i.test(srcTrim) && !/\}\s*$/.test(srcTrim);

  // Match the statement prefix before interpreting callback arguments or
  // accessibility text as shapes and arrows. A node named click can still
  // have a shape or an outgoing edge immediately after its name.
  const next = tokens[cursor + 1];
  const metadata = /^acc(?:Title|Descr)\s*[:{]/i.test(srcTrim);
  if (!metadata && (next?.type === 'ARROW' || next?.type === 'ARROW_LABEL' ||
      next?.type === 'NODE_SHAPE' || next?.type === 'AND')) return null;

  let rawText = srcTrim;
  let cur = cursor;
  // Consume the rest of this source line.
  while (
    cur < tokens.length &&
    tokens[cur].type !== 'NEWLINE' &&
    tokens[cur].type !== 'EOF'
  ) {
    cur++;
  }

  // A lone click or click B stays a normal node definition.
  if (!metadata && cur - cursor < (isClick ? 3 : 2)) return null;

  // Multiline accDescr { ... } block: consume verbatim until the closing }.
  // Driven off source lines (not tokens) because lines like `}` produce
  // no tokens in the flowchart lexer.
  if (isAccDescrBlock) {
    const block = [rawText];
    let idx = lineNo; // 0-based index of the source line after the opener
    while (idx < inputLines.length) {
      const src = (inputLines[idx] ?? '').trim();
      idx++;
      block.push(src === '' ? '' : '    ' + src);
      if (/^\}/.test(src)) break;
    }
    // Advance the cursor past every token on the consumed source lines.
    // Consumed 1-based lines are lineNo..idx, so drop tokens with line <= idx.
    while (
      cur < tokens.length &&
      tokens[cur].type !== 'EOF' &&
      tokens[cur].line <= idx
    ) {
      cur++;
    }
    rawText = block.join('\n');
  }

  ast.rawLines.push({ type: 'raw', text: rawText });
  return cur;
}
