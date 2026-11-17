"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function setup() {
  const elements = new Map();
  const listeners = [];
  let focused = null;
  const element = (selector) => {
    if (!elements.has(selector)) {
      elements.set(selector, {
        hidden: selector === "#tab-overview",
        open: false,
        classList: { toggle() {}, add() {}, remove() {} },
        addEventListener() {},
        focus() { focused = selector; },
        blur() { if (focused === selector) focused = null; },
      });
    }
    return elements.get(selector);
  };
  const document = {
    body: element("body"),
    get activeElement() { return focused === null ? null : element(focused); },
    querySelector: element,
    querySelectorAll: () => [],
    addEventListener(type, listener) {
      if (type === "keydown") listeners.push(listener);
    },
  };
  const source = fs.readFileSync(path.join(__dirname, "../group_grading/static/app.js"), "utf8");
  const context = {
    document,
    window: { addEventListener() {} },
    localStorage: { getItem: () => null },
    FormData: class FormData {},
    fetch: () => new Promise(() => {}),
  };
  vm.runInNewContext(source, context);
  return {
    element,
    get focused() { return focused; },
    showTab(name) { context.showTab(name); },
    matchesStudents(query, students) {
      context.students = students;
      vm.runInNewContext("S.students = students", context);
      element("#student-search").value = query;
      return vm.runInNewContext("matchingStudents().map((student) => student.id).join(',')", context);
    },
    keydown(key, options = {}) {
      const { editable = "", ...props } = options;
      const event = {
        key,
        target: { closest: (selector) => selector.split(", ").includes(editable) },
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        ...props,
      };
      for (const listener of listeners) listener(event);
      return event;
    },
  };
}

test("switching tabs clears focus from the previous control", () => {
  for (const selector of ['[data-tab="grading"]', "#grade-submission"]) {
    const app = setup();
    app.element(selector).focus();
    app.showTab("overview");
    assert.equal(app.focused, null, selector);
  }
});

test("typing from a button focuses student search without cancelling the character", () => {
  for (const key of ["a", "A", "1", "-"]) {
    const app = setup();
    const event = app.keydown(key, { shiftKey: key === "A" });
    assert.equal(app.focused, "#student-search");
    assert.equal(event.defaultPrevented, false);
  }
});

test("space, shortcuts, composition and editable controls retain their behavior", () => {
  for (const [key, options] of [
    [" ", {}], ["Enter", {}], ["a", { ctrlKey: true }], ["a", { metaKey: true }],
    ["a", { altKey: true }], ["a", { isComposing: true }],
    ["a", { defaultPrevented: true }], ...["input", "textarea", "select", "[contenteditable]"]
      .map((editable) => ["a", { editable }]),
  ]) {
    const app = setup();
    app.keydown(key, options);
    assert.equal(app.focused, null, `${key} ${JSON.stringify(options)}`);
  }
});

test("the shortcut is inactive outside submissions and while the report is open", () => {
  const hidden = setup();
  hidden.element("#tab-submissions").hidden = true;
  hidden.keydown("a");
  assert.equal(hidden.focused, null);

  const dialog = setup();
  dialog.element("#report-dialog").open = true;
  dialog.keydown("a");
  assert.equal(dialog.focused, null);
});

test("student search matches each partial query word independently", () => {
  const app = setup();
  const students = [
    { id: "1001", first_name: "Anna", name: "Miller" },
    { id: "1002", first_name: "Ben", name: "Smith" },
  ];
  assert.equal(app.matchesStudents("mille ann", students), "1001");
  assert.equal(app.matchesStudents("ben smith extra", students), "");
  assert.equal(app.matchesStudents("1002", students), "1002");
});
