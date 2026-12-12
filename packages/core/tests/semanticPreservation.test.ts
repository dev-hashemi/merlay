import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import type { FlowDB } from 'mermaid/dist/diagrams/flowchart/flowDb.js';
import type { ClassDB } from 'mermaid/dist/diagrams/class/classDb.js';
import type { MindmapDB } from 'mermaid/dist/diagrams/mindmap/mindmapDb.js';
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

const states = 'stateDiagram-v2\nReady : Wait for user\nReady : Start service\nReady --> Done';
test('renaming a different state preserves all descriptions in order', async () => {
  await checkEdit(states, states + '\nstate "Renamed" as Done', async code => {
    const db = await database(code) as unknown as {
      extract(doc: unknown): void;
      getRootDocV2(): unknown;
      getStates(): Map<string, { descriptions: string[] }>;
    };
    db.extract(db.getRootDocV2());
    return [...db.getStates()].map(([id, s]) => [id, [...s.descriptions]]).sort();
  }, 'Done');
});

test('an ambiguous single-label edit cannot replace multiple state descriptions', () => {
  const driver = getDriverForCode(states);
  const ast = driver.parse(states);
  assert.throws(() => driver.mutations.updateNodeLabel(ast, 'Ready', 'Renamed'), /description/i);
  assert.match(driver.serialize(ast), /Wait for user[\s\S]*Start service/);
});

test('changing the shape cannot silently remove multiple state descriptions', () => {
  const driver = getDriverForCode(states);
  const ast = driver.parse(states);
  assert.throws(() => driver.mutations.updateNodeKind(ast, 'Ready', 'choice'), /description/i);
  assert.match(driver.serialize(ast), /Wait for user[\s\S]*Start service/);
});

async function classDetails(code: string) {
  const db = await database(code) as ClassDB;
  const user = db.getClasses().get('User')!;
  return [user.label, user.link];
}

for (const body of [
  'class User\nlink User "https://example.org"',
  'link User "https://example.org"\nclass User',
  'class User\nclick User href "https://example.org"',
]) {
  test('class link keeps its original effect in ' + body.replace('\n', ' / '), async () => {
    const source = 'classDiagram\n' + body;
    await checkEdit(source, source.replace('class User', 'class User["Renamed"]'), classDetails, 'User');
  });
}

test('adding a link visually creates an active class link', async () => {
  const source = 'classDiagram\nclass User';
  const driver = getDriverForCode(source);
  const ast = driver.parse(source);
  driver.mutations.setNodeLink!(ast, 'User', { url: 'https://example.org' });
  assert.deepEqual(await classDetails(driver.serialize(ast)), ['User', 'https://example.org/']);
});

for (const topic of ['Topic:::urgent', 'Task: Task1', '"Quoted"', 'Topic\n      :::urgent']) {
  test('mindmap preserves bare topic ' + topic.trim().replaceAll('\n', ' / '), async () => {
    const source = 'mindmap\n  Root\n    ' + topic;
    await checkEdit(source, source.replace('Root', 'Renamed'), async code => {
      const db = await database(code) as unknown as MindmapDB;
      const root = db.getMindmap()!;
      return [root.descr, root.children.map(child => [child.descr, child.type, child.class])];
    }, 'node_0');
  });
}
