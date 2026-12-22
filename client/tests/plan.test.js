import { describe, expect, it } from "vitest";
import { PLAN_PACKAGES } from "../src/askMajid/knowledge";
import { planHtml, readPlan } from "../src/Estimator/plan";
import { samplePlan } from "./samplePlan";

describe("readPlan", () => {
  it("keeps a good plan and adds the package's own time and text", () => {
    const pkg = PLAN_PACKAGES.app[0];
    const plan = readPlan(samplePlan());
    expect(plan).toMatchObject({ kind: "app", title: "A dog-walking app", package: pkg.title, packageTime: pkg.time, packageText: pkg.text });
  });

  it("takes the kind from the package, not from what was sent", () => {
    expect(readPlan(samplePlan({ kind: "app", package: PLAN_PACKAGES.website[0].title })).kind).toBe("website");
  });

  it.each([
    ["nothing", undefined],
    ["text", "a plan"],
    ["an unknown package", samplePlan({ package: "Free Package" })],
    ["a Care Plan", samplePlan({ package: "Care Plan" })],
    ["no title", samplePlan({ title: "  " })],
    ["no screens", samplePlan({ screens: [] })],
    ["features that aren't a list", samplePlan({ features: "many" })],
    ["only made-up timeline steps", samplePlan({ timeline: [{ step: "Party", text: "x", time: "1 week", weeks: 1 }] })],
  ])("refuses %s", (_, value) => {
    expect(readPlan(value)).toBeNull();
  });

  it("cuts long lists and long text", () => {
    const many = (item) => Array.from({ length: 20 }, () => item);
    const plan = readPlan(
      samplePlan({
        title: "t".repeat(500),
        screens: many({ name: "Home", text: "x".repeat(500) }),
        features: many({ name: "Sign-in", tag: "Accounts" }),
        questions: many("Who is it for?"),
      })
    );
    expect(plan.title).toHaveLength(120);
    expect(plan.screens).toHaveLength(8);
    expect(plan.screens[0].text).toHaveLength(160);
    expect(plan.features).toHaveLength(6);
    expect(plan.questions).toHaveLength(3);
  });

  it.each([
    [500, 26],
    [-3, 0.5],
    ["soon", 1],
  ])("keeps weeks sensible: %s becomes %s", (weeks, expected) => {
    expect(readPlan(samplePlan({ timeline: [{ step: "Build", text: "x", time: "y", weeks }] })).timeline[0].weeks).toBe(expected);
  });
});

describe("planHtml", () => {
  it("escapes the plan's text", () => {
    const html = planHtml(readPlan(samplePlan({ title: "<script>alert(1)</script>", questions: ['<img src="x">'] })));
    expect(html).not.toMatch(/<script|<img/);
    expect(html).toContain("&lt;script&gt;");
  });
});
