"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function setup(data, filter = "") {
  class Element {
    constructor(tag) {
      this.tag = tag;
      this.children = [];
      this.attributes = {};
      this.listeners = {};
      this.classList = { toggle() {} };
      this.value = "";
    }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    addEventListener(name, callback) { this.listeners[name] = callback; }
  }
  const elements = new Map();
  const element = (selector) => {
    if (!elements.has(selector)) elements.set(selector, new Element(selector));
    return elements.get(selector);
  };
  const document = {
    body: element("body"),
    querySelector: element,
    querySelectorAll: () => [],
    createElement: (tag) => new Element(tag),
    addEventListener() {},
  };
  const context = vm.createContext({
    document,
    window: { addEventListener() {} },
    localStorage: { getItem: () => null },
    FormData: class FormData {},
    fetch: () => new Promise(() => {}),
    data,
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../group_grading/static/app.js"), "utf8"), context);
  vm.runInContext("O.data = data; openGrading = (id) => { clickedSubmission = id; }", context);
  element("#overview-filter").value = filter;
  vm.runInContext("renderOverview()", context);
  return { element, context };
}

test("overview submission tooltips include the full group even when filtered", async () => {
  const cell = { submission_id: "A1-002", points: 8, max: 10, duplicates: ["A1-001"], group: ["1", "2", "unknown"] };
  const data = {
    assignments: [{ name: "A1", max: 10 }, { name: "A2", max: 10 }],
    rows: [
      { student: { id: "1", first_name: "Anna", name: "Miller" }, assignments: { A1: cell, A2: { submission_id: "A2-001", points: null, max: 10, duplicates: [], group: ["1"] } }, total: 8, max: 20, percent: 40 },
      { student: { id: "2", first_name: "Ben", name: "Smith" }, assignments: { A1: cell }, total: 8, max: 20, percent: 40 },
    ],
  };
  const app = setup(data, "Anna");
  const table = app.element("#overview-table");
  assert.equal(table.children.length, 2);
  const graded = table.children[1].children[3];
  const ungraded = table.children[1].children[4];
  assert.equal(graded.attributes.title, "A1-002 ⚠ also in A1-001\nGroup: Anna Miller, Ben Smith, unknown");
  assert.equal(ungraded.attributes.title, "A2-001\nGroup: Anna Miller");
  assert.equal(ungraded.children[0].children[0], "ungraded");
  await graded.children[0].listeners.click();
  assert.equal(vm.runInContext("clickedSubmission", app.context), "A1-002");
});
