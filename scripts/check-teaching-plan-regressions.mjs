import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from '../frontend/node_modules/typescript/lib/typescript.js';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const compile = (code) => ts.transpileModule(code, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
// Exercise the actual component handlers without installing a rendering test framework.
function handler(path, name, context) {
  const text = source(path);
  const ast = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let code;
  function visit(node) {
    if (node.name?.getText(ast) === name) {
      if (ts.isFunctionDeclaration(node)) code = node.getText(ast);
      if (ts.isVariableDeclaration(node)) code = `const ${node.getText(ast)};`;
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.ok(code, `Missing handler ${name}`);
  return Function(...Object.keys(context), `${compile(code)}; return ${name};`)(...Object.values(context));
}

test('replacing a preview tolerates cleanup failure; failed AI keeps old files intact', async () => {
  for (const providerFails of [false, true]) {
    const previous = [{ title: 'Old', items: [] }];
    let modules = previous;
    const oldFiles = { item: [{ token: 'one' }, { token: 'two' }] };
    let files = oldFiles;
    const removed = [];
    const errors = [];
    const propose = handler('frontend/app/components/course-view/TeachingPlanView.tsx', 'propose', {
      inFlight: { current: false }, locked: false, alive: { current: true },
      input: { subjectName: 'Networks', learningObjectives: 'Configure a local network.', mainTopics: 'TCP/IP\nRouting', syllabus: 'An educational outline with goals and detailed networking topics for students.', moduleCount: 1 },
      modules, files, courseId: '1', confirm: async () => true,
      suggestTeachingPlan: async (_, __, refresh) => {
        assert.equal(refresh, providerFails);
        if (providerFails) throw Error('Unavailable');
        return { input: {}, proposal: [{ title: 'New', items: [] }] };
      },
      orderPlanModules: (value) => value, newPlanItem: () => ({}),
      deletePlanFile: async (_, token) => { removed.push(token); if (token === 'two') throw Error('Offline'); },
      setModules: (value) => { modules = value; }, setFiles: (value) => { files = value; },
      setInput() {}, setProvenance() {}, setDirty() {}, setPending() {}, setBusy() {},
      setError: (value) => errors.push(value), message: (error) => error.message,
    });
    await propose(true, providerFails);
    if (providerFails) {
      assert.equal(modules, previous);
      assert.equal(files, oldFiles);
      assert.deepEqual(removed, []);
      assert.match(errors.at(-1), /Unavailable/);
    } else {
      assert.equal(modules[0].title, 'New');
      assert.deepEqual(files, {});
      assert.deepEqual(removed, ['one', 'two']);
      assert.equal(errors.at(-1), '');
    }
  }
});

test('editor stays locked through overlapping uploads and content insertion, including failure', async () => {
  const path = 'frontend/components/editor/RichTextEditor.tsx';
  const events = [];
  const context = { activeUploads: { current: 0 }, uploadStateRef: { current: (value) => events.push(value) } };
  const beginUpload = handler(path, 'beginUpload', context);
  const endUpload = handler(path, 'endUpload', context);
  let resolveImage;
  let rejectAttachment;
  const image = new Promise((resolve) => { resolveImage = resolve; });
  const attachment = new Promise((_, reject) => { rejectAttachment = reject; });
  const chain = { focus() { return this; }, setImage() { events.push('inserted'); return this; }, run() {} };
  const editor = { chain: () => chain };
  const shared = {
    beginUpload, endUpload, editorRef: { current: editor },
    uploadRef: { current: () => image }, uploadAttachmentRef: { current: () => attachment },
    setUploading() {}, setUploadingAttachment() {}, setUploadError() {}, formatFileSize: String,
  };
  const uploadImage = handler(path, 'insertImageFiles', shared);
  const uploadAttachment = handler(path, 'handleAttachmentUpload', shared);
  const first = uploadImage(editor, [{ name: 'image.png' }]);
  const second = uploadAttachment({ target: { files: [{ name: 'file.pdf' }], value: 'file.pdf' } });
  assert.deepEqual(events, [true]);
  resolveImage('https://example.com/image.png');
  await first;
  assert.deepEqual(events, [true, 'inserted']);
  rejectAttachment(Error('Offline'));
  await second;
  assert.deepEqual(events, [true, 'inserted', false]);
});

test('objectives and topics are required before suggesting or applying a preview', async () => {
  const input = { subjectName: 'Networks', learningObjectives: 'Configure LANs', mainTopics: 'TCP/IP\nRouting', syllabus: 'An educational outline with detailed networking topics and practice exercises.', moduleCount: 1 };
  const modules = [{ title: 'Introduction', items: [{ kind: 'LESSON', title: 'TCP/IP', lessonType: 'PAGE', content: '<p>Content</p>' }] }];
  const previewError = handler('frontend/lib/teaching-plan-utils.ts', 'planPreviewError', { exports: {} });
  assert.equal(previewError(input, modules), '');
  for (const field of ['learningObjectives', 'mainTopics']) {
    const errors = [];
    const incomplete = { ...input, [field]: ' \n ' };
    const propose = handler('frontend/app/components/course-view/TeachingPlanView.tsx', 'propose', {
      input: incomplete, inFlight: { current: false }, locked: false,
      setError: (value) => errors.push(value),
    });
    await propose(true);
    await propose(false);
    assert.equal(errors.length, 2);
    assert.match(errors[0], /mục tiêu học tập/);
    assert.match(previewError(incomplete, modules), /bắt buộc/);
  }
});

test('Back guard preserves Next state, confirms before leaving, and lets clean plans leave', async () => {
  const module = { exports: {} };
  Function('exports', compile(source('frontend/lib/teaching-plan-back-guard.ts')))(module.exports);
  const { installTeachingPlanBackGuard } = module.exports;
  const entries = [{ previous: true }, { __NA: true, tree: { route: 'plan' } }];
  let index = 1;
  let listener;
  let dirty = true;
  let allow = false;
  let prompts = 0;
  const browser = {
    location: { href: 'https://example.com/plan' },
    addEventListener: (_, value) => { listener = value; },
    removeEventListener: (_, value) => { assert.equal(listener, value); listener = undefined; },
    history: {
      get state() { return entries[index]; },
      replaceState: (value) => { entries[index] = value; },
      pushState: (value) => { entries.splice(++index, entries.length, value); },
      forward: () => browser.history.go(1),
      go: (offset) => {
        index += offset;
        listener?.({ state: entries[index], stopImmediatePropagation() {} });
      },
    },
  };
  let cleanup = installTeachingPlanBackGuard(browser, () => dirty, async () => { prompts++; return allow; });
  assert.equal(entries[2].__NA, true);
  assert.deepEqual(entries[2].tree, { route: 'plan' });
  browser.history.go(-1);
  await Promise.resolve();
  assert.equal(index, 2);
  assert.equal(prompts, 1);
  cleanup();
  cleanup = installTeachingPlanBackGuard(browser, () => dirty, async () => { prompts++; return allow; });
  assert.equal(entries.length, 3);
  allow = true;
  browser.history.go(-1);
  await Promise.resolve();
  assert.equal(index, 0);
  cleanup();
  index = 2;
  dirty = false;
  cleanup = installTeachingPlanBackGuard(browser, () => dirty, async () => { throw Error('Must not prompt'); });
  browser.history.go(-1);
  await Promise.resolve();
  assert.equal(index, 0);
  cleanup();
});
