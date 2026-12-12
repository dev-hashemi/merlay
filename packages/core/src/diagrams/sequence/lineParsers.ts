/**
 * Line-level parsers for sequence participants, boxes, and messages.
 */

import { SequenceArrowType, SequenceParticipantKind } from './types';

export const SEQUENCE_ARROWS: Array<{ token: string; type: SequenceArrowType }> = [
  { token: '<<-->>', type: 'dotted_bidirectional' },
  { token: '<<->>', type: 'solid_bidirectional' },
  { token: '-->>', type: 'dotted_arrow' },
  { token: '->>', type: 'solid_arrow' },
  { token: '-->', type: 'dotted_open' },
  { token: '->', type: 'solid_open' },
  { token: '--x', type: 'dotted_cross' },
  { token: '-x', type: 'solid_cross' },
  { token: '--)', type: 'dotted_async' },
  { token: '-)', type: 'solid_async' },
];

export interface ParsedMessage {
  from: string;
  to: string;
  arrow: SequenceArrowType;
  arrowToken: string;
  label: string;
  activateTarget: boolean;
  deactivateSender: boolean;
}

export interface ParsedParticipant {
  id: string;
  label: string;
  kind: SequenceParticipantKind;
}

export interface ParsedBox {
  color?: string;
  label?: string;
  wasQuoted?: boolean;
}

export function unquote(str: string): string {
  let trimmed = str.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    trimmed = trimmed.slice(1, -1);
  }
  return trimmed.replace(/\\"/g, '"').replace(/\\'/g, "'").replace(/\\\\/g, '\\');
}

export function parseParticipantLine(line: string): ParsedParticipant | null {
  const match = line.match(/^(participant|actor)\s+(.+)$/i);
  if (!match) return null;

  const kind: SequenceParticipantKind = match[1].toLowerCase() === 'actor' ? 'actor' : 'participant';
  const rest = match[2].trim();

  // Check for " as "
  const asMatch = rest.match(/^(.*?)\s+as\s+(.*)$/i);
  if (asMatch) {
    const left = asMatch[1].trim();
    const right = asMatch[2].trim();

    // If left is quoted, it's the label and right is the alias/id
    // e.g. participant "Alice Doe" as AD
    if ((left.startsWith('"') || left.startsWith("'")) && !right.startsWith('"') && !right.startsWith("'")) {
      return {
        id: right,
        label: unquote(left),
        kind,
      };
    }

    // Standard form: participant ID as "Label" or participant ID as Label
    return {
      id: unquote(left),
      label: unquote(right),
      kind,
    };
  }

  // No " as ": participant Alice or participant "Alice Doe"
  const unquoted = unquote(rest);
  return {
    id: unquoted,
    label: unquoted,
    kind,
  };
}

export function parseBoxLine(line: string): ParsedBox | null {
  const match = line.match(/^box(?:\s+(.*))?$/i);
  if (!match) return null;

  const rest = match[1]?.trim();
  if (!rest) {
    return { label: undefined, color: undefined };
  }

  // Check if starts with rgb(...) or color word
  // e.g. box rgb(33, 66, 99) Description
  // e.g. box Aqua "Description"
  // e.g. box "Description"
  const rgbMatch = rest.match(/^(rgb\([^)]+\)|rgba\([^)]+\))(?:\s+(.*))?$/i);
  if (rgbMatch) {
    const rawLabel = rgbMatch[2]?.trim();
    const wasQuoted = !!rawLabel && ((rawLabel.startsWith('"') && rawLabel.endsWith('"')) || (rawLabel.startsWith("'") && rawLabel.endsWith("'")));
    return {
      color: rgbMatch[1],
      label: rawLabel ? unquote(rawLabel) : undefined,
      wasQuoted,
    };
  }

  const parts = rest.split(/\s+/);
  // Known colors or transparent
  const firstWord = parts[0];
  const isColor =
    /^(transparent|aqua|aquamarine|azure|beige|bisque|black|blue|blueviolet|brown|burlywood|cadetblue|chartreuse|chocolate|coral|cornflowerblue|cornsilk|crimson|cyan|darkblue|darkcyan|darkgoldenrod|darkgray|darkgreen|darkgrey|darkkhaki|darkmagenta|darkolivegreen|darkorange|darkorchid|darkred|darksalmon|darkseagreen|darkslateblue|darkslategray|darkslategrey|darkturquoise|darkviolet|deeppink|deepskyblue|dimgray|dimgrey|dodgerblue|firebrick|floralwhite|forestgreen|fuchsia|gainsboro|ghostwhite|gold|goldenrod|gray|green|greenyellow|grey|honeydew|hotpink|indianred|indigo|ivory|khaki|lavender|lavenderblush|lawngreen|lemonchiffon|lightblue|lightcoral|lightcyan|lightgoldenrodyellow|lightgray|lightgreen|lightgrey|lightpink|lightsalmon|lightseagreen|lightskyblue|lightslategray|lightslategrey|lightsteelblue|lightyellow|lime|limegreen|linen|magenta|maroon|mediumaquamarine|mediumblue|mediumorchid|mediumpurple|mediumseagreen|mediumslateblue|mediumspringgreen|mediumturquoise|mediumvioletred|midnightblue|mintcream|mistyrose|moccasin|navajowhite|navy|oldlace|olive|olivedrab|orange|orangered|orchid|palegoldenrod|palegreen|paleturquoise|palevioletred|papayawhip|peachpuff|peru|pink|plum|powderblue|purple|rebeccapurple|red|rosybrown|royalblue|saddlebrown|salmon|sandybrown|seagreen|seashell|sienna|silver|skyblue|slateblue|slategray|slategrey|snow|springgreen|steelblue|tan|teal|thistle|tomato|turquoise|violet|wheat|white|whitesmoke|yellow|yellowgreen|#[0-9a-fA-F]{3,8})$/i.test(
      firstWord
    );

  if (isColor && parts.length > 1) {
    const labelPart = rest.slice(firstWord.length).trim();
    const wasQuoted = (labelPart.startsWith('"') && labelPart.endsWith('"')) || (labelPart.startsWith("'") && labelPart.endsWith("'"));
    return {
      color: firstWord,
      label: unquote(labelPart),
      wasQuoted,
    };
  } else if (isColor && parts.length === 1) {
    return {
      color: firstWord,
      label: undefined,
    };
  }

  const wasQuoted = (rest.startsWith('"') && rest.endsWith('"')) || (rest.startsWith("'") && rest.endsWith("'"));
  return {
    color: undefined,
    label: unquote(rest),
    wasQuoted,
  };
}

export function parseMessageLine(line: string): ParsedMessage | null {
  const trimmed = line.trim();
  // Quick guards against known non-messages
  if (
    /^(participant|actor|box|end|note|loop|alt|else|opt|par|and|critical|option|break|rect|activate|deactivate|link|links|autonumber|accTitle|accDescr|title|%%|---)\b/i.test(
      trimmed
    )
  ) {
    return null;
  }

  // The first operator wins. The table lists longer tokens first for
  // overlapping arrows at the same position. Message text is opaque.
  for (let arrowIdx = 1; arrowIdx < trimmed.length; arrowIdx++) {
    if (trimmed[arrowIdx] === ':') break;
    if (trimmed[arrowIdx] !== '-' && trimmed[arrowIdx] !== '<') continue;
    const arrow = SEQUENCE_ARROWS.find(entry => trimmed.startsWith(entry.token, arrowIdx));
    if (!arrow) continue;
    const { token, type } = arrow;

    const fromPart = trimmed.slice(0, arrowIdx).trim();
    if (!fromPart) continue;

    let afterArrow = trimmed.slice(arrowIdx + token.length).trim();
    let activateTarget = false;
    let deactivateSender = false;

    // Check for + or -
    if (afterArrow.startsWith('+')) {
      activateTarget = true;
      afterArrow = afterArrow.slice(1).trim();
    } else if (afterArrow.startsWith('-')) {
      deactivateSender = true;
      afterArrow = afterArrow.slice(1).trim();
    }

    if (afterArrow.startsWith('+')) {
      activateTarget = true;
      afterArrow = afterArrow.slice(1).trim();
    } else if (afterArrow.startsWith('-')) {
      deactivateSender = true;
      afterArrow = afterArrow.slice(1).trim();
    }

    // Now split target and label by colon
    let toPart = '';
    let label = '';

    const colonIdx = afterArrow.indexOf(':');
    if (colonIdx >= 0) {
      toPart = afterArrow.slice(0, colonIdx).trim();
      label = afterArrow.slice(colonIdx + 1).trim();
    } else {
      toPart = afterArrow.trim();
      label = '';
    }

    if (!toPart) continue;

    return {
      from: unquote(fromPart),
      to: unquote(toPart),
      arrow: type,
      arrowToken: token,
      label,
      activateTarget,
      deactivateSender,
    };
  }

  return null;
}
