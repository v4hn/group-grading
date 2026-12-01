"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function setup(data) {
  class Element {
    constructor(tag) {
      this.tag = tag;
      this.children = [];
      this.attributes = {};
      this.listeners = {};
      this.classList = { toggle() {}, add() {}, remove() {} };
      this.style = {};
      this.value = "";
      this.hidden = false;
      this.offsetWidth = 100;
      this.offsetHeight = 20;
    }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    addEventListener(name, callback) { this.listeners[name] = callback; }
    getBoundingClientRect() { return { left: 100, top: 100, width: 8 }; }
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
    createElementNS: (_, tag) => new Element(tag),
    addEventListener() {},
  };
  const context = vm.createContext({
    document,
    window: { addEventListener() {}, innerWidth: 800 },
    localStorage: { getItem: () => null },
    FormData: class FormData {},
    fetch: () => new Promise(() => {}),
    data,
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../group_grading/static/app.js"), "utf8"), context);
  vm.runInContext("T.data = data", context);
  return { element, context, render: () => vm.runInContext("renderStatistics()", context) };
}

const data = {
  max: 20,
  assignments: [{ name: "A1", max: 10 }, { name: "A2", max: 10 }],
  rows: [
    { student: { id: "1", first_name: "Anna", name: "Miller" }, total: 15, complete: true },
    { student: { id: "2", first_name: "Ben", name: "Smith" }, total: 15, complete: true },
    { student: { id: "3", first_name: "Clara", name: "Jones" }, total: 0, complete: false },
  ],
  submissions: [{ id: "A1-001", assignment: "A1", points: 12, complete: true, group: ["1", "2"] }],
};

function selectCategory(app, name) {
  const categories = app.element("#statistics-selection");
  if (!categories.children.length) app.render();
  categories.children
    .find((button) => button.attributes["data-category"] === name)
    .listeners.click();
}

test("student distribution stacks equal scores and shows names on hover and focus", () => {
  const app = setup(data);
  app.render();
  const host = app.element("#statistics-chart");
  assert.equal(app.element("#statistics-selection").children.length, 3);
  assert.equal(app.element("#statistics-selection").children[0].attributes["aria-pressed"], "true");
  const svg = host.children[0].children[0];
  const circles = svg.children.filter((child) => child.tag === "circle");
  const labels = svg.children.filter((child) => child.tag === "text").map((child) => child.textContent);
  assert.equal(app.element("#statistics-count").textContent, "3 students");
  assert.equal(circles.length, 3);
  assert.ok(svg.children.some((child) => child.tag === "path" && child.attributes.class === "chart-density"));
  assert.ok(svg.children.some((child) => child.tag === "path" && child.attributes.class === "chart-density-area" && child.attributes.d.endsWith("Z")));
  assert.deepEqual(labels.filter((label) => /^\d+%$/.test(label)), Array.from({ length: 21 }, (_, index) => `${index * 5}%`));
  assert.ok(!svg.children.some((child) => child.tag === "rect"));
  assert.notEqual(circles[1].attributes.cy, circles[2].attributes.cy);
  circles[1].listeners.mouseenter();
  assert.equal(host.children[1].textContent, "Anna Miller (1):\n15 points");
  assert.equal(host.children[1].hidden, false);
  circles[1].listeners.mouseleave();
  assert.equal(host.children[1].hidden, true);
  circles[2].listeners.focus();
  assert.equal(host.children[1].textContent, "Ben Smith (2):\n15 points");
});

test("assignment distribution uses submission scores, includes bonus points and handles empty data", () => {
  const app = setup(data);
  selectCategory(app, "A1");
  app.render();
  const host = app.element("#statistics-chart");
  const svg = host.children[0].children[0];
  const circle = svg.children.find((child) => child.tag === "circle");
  assert.equal(app.element("#statistics-count").textContent, "1 submission");
  assert.equal(circle.attributes["aria-label"], "A1-001: 12 points (Group: Anna Miller, Ben Smith)");
  assert.equal(circle.attributes.cx, "876");
  const tickLabels = svg.children.filter((child) => child.tag === "text").map((child) => child.textContent).filter((label) => /^\d+%$/.test(label));
  assert.deepEqual(tickLabels, Array.from({ length: 25 }, (_, index) => `${index * 5}%`));
  circle.listeners.mouseenter();
  assert.equal(host.children[1].textContent, "A1-001:\n12 points (Group: Anna Miller, Ben Smith)");
  circle.listeners.mouseleave();
  assert.equal(host.children[1].hidden, true);
  circle.listeners.focus();
  assert.equal(host.children[1].textContent, "A1-001:\n12 points (Group: Anna Miller, Ben Smith)");

  selectCategory(app, "A2");
  assert.equal(host.children[0].children[0], "No submissions yet.");
});

test("incomplete submissions remain in the plot and incomplete dots are faint", () => {
  const app = setup({
    ...data,
    submissions: [
      ...data.submissions,
      { id: "A1-002", assignment: "A1", points: 0, complete: false, group: ["3", "unknown"] },
    ],
  });
  selectCategory(app, "A1");
  const circles = app.element("#statistics-chart").children[0].children[0].children.filter((child) => child.tag === "circle");
  assert.equal(app.element("#statistics-count").textContent, "2 submissions");
  assert.equal(circles.length, 2);
  assert.equal(circles.find((circle) => circle.attributes["aria-label"].startsWith("A1-002:")).attributes.class, "chart-point incomplete");
  const incomplete = circles.find((circle) => circle.attributes["aria-label"].startsWith("A1-002:"));
  incomplete.listeners.mouseenter();
  assert.equal(app.element("#statistics-chart").children[1].textContent, "A1-002:\n0 points (Group: Clara Jones, unknown)");

  const studentApp = setup(data);
  studentApp.render();
  const studentCircles = studentApp.element("#statistics-chart").children[0].children[0].children.filter((child) => child.tag === "circle");
  assert.equal(studentCircles.find((circle) => circle.attributes["aria-label"].startsWith("Clara Jones (3):")).attributes.class, "chart-point incomplete");
});

test("clicking statistic points opens grading or a filtered student overview", () => {
  const assignmentApp = setup(data);
  vm.runInContext("openGrading = (id) => { clickedSubmission = id; }", assignmentApp.context);
  selectCategory(assignmentApp, "A1");
  assignmentApp.render();
  const assignmentSvg = assignmentApp.element("#statistics-chart").children[0].children[0];
  assignmentSvg.children.find((child) => child.tag === "circle").listeners.click();
  assert.equal(vm.runInContext("clickedSubmission", assignmentApp.context), "A1-001");

  const studentApp = setup(data);
  vm.runInContext("showTab = (name) => { openedTab = name; }", studentApp.context);
  studentApp.render();
  const studentSvg = studentApp.element("#statistics-chart").children[0].children[0];
  studentSvg.children.find((child) => child.tag === "circle").listeners.click();
  assert.equal(studentApp.element("#overview-filter").value, "Clara Jones");
  assert.equal(vm.runInContext("openedTab", studentApp.context), "overview");
});