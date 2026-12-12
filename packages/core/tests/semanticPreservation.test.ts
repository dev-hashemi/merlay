import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import type { FlowDB } from 'mermaid/dist/diagrams/flowchart/flowDb.js';
import type { SequenceDB } from 'mermaid/dist/diagrams/sequence/sequenceDb.js';
import { getDriverForCode } from '../src/diagrams/registry';

// Mermaid initializes its sanitizer on import. Snapshot each database before
// parsing the next string, because a subsequent parse may reuse the database.
const { window } = new JSDOM('');
Object.assign(globalThis, { window, document: window.document, Option: window.Option });
const engine = import('mermaid');
test.before(async () => { (await engine).default.initialize({ startOnLoad: false }); });
async function database(code: string) {
  const { default: mermaid } = await engine;
  return (await mermaid.mermaidAPI.getDiagramFromText(code)).db;
}

async function checkEdit(source: string, expected: string, inspect: (code: string) => Promise<unknown>, rename?: string) {
  const driver = getDriverForCode(source);
  const ast = driver.parse(source);
  const original = await inspect(source);
  const edited = driver.clone(ast);
  if (rename) driver.mutations.updateNodeLabel(edited, rename, 'Renamed');
  else driver.mutations.setAutonumbered!(edited, true);
  assert.deepEqual(await inspect(driver.serialize(edited)), await inspect(expected), 'visual edit');
  assert.deepEqual(await inspect(driver.serialize(ast)), original, 'plain round trip');
  const themed = driver.clone(ast);
  driver.mutations.setTheme!(themed, 'dark');
  const output = driver.serialize(themed);
  assert.match(output, /theme: dark/);
  assert.deepEqual(await inspect(output), original, 'theme edit');
}

async function flow(code: string) {
  const db = await database(code) as FlowDB;
  return {
    nodes: [...db.getVertices()].map(([id, v]) => [id, v.text]).sort(),
    groups: db.getSubGraphs().map(g => [g.id, g.title, [...g.nodes].sort()]),
    edges: db.getEdges().map(e => [e.start, e.end, e.type, e.text]),
  };
}

for (const body of [
  'subgraph "Payment Processing"\nA --> B\nend',
  'subgraph Payment Processing\nA --> B\nend',
  'subgraph Outer Group\nsubgraph Inner Group\nA --> B\nend\nend',
  'subgraph Same Name\nA\nend\nsubgraph Same Name\nB\nend',
  'subgraph pp [Payment Processing]\nA --> B\nend',
]) {
  test('flowchart preserves group identity and membership in ' + body.replaceAll('\n', ' / '), async () => {
    const source = 'flowchart LR\n' + body;
    await checkEdit(source, source.replace('B\n', 'B[Renamed]\n'), flow, 'B');
  });
}

async function sequence(code: string) {
  const db = await database(code) as SequenceDB;
  return {
    actors: [...db.getActors().keys()],
    boxes: db.getBoxes().map(b => [b.name, [...b.actorKeys]]),
    messages: db.getMessages().map(m => [m.from, m.type, m.to, m.message]),
  };
}

for (const body of [
  'A->>B: x -->> y',
  'A-)B: next: C<<-->>D',
  'participant Client\nbox Backend\nparticipant Server\nend\nClient->>Server: Request',
  'participant A\nbox One\nactor B\nend\nparticipant C\nbox Two\nparticipant D\nend\nA->>D: hello',
]) {
  test('sequence numbering preserves ' + body.replaceAll('\n', ' / '), async () => {
    await checkEdit('sequenceDiagram\n' + body, 'sequenceDiagram\nautonumber\n' + body, sequence);
  });
}
