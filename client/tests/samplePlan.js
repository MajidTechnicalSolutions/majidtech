import { PLAN_PACKAGES } from "../src/askMajid/knowledge";

// A plan as Claude writes it; pass fields to change them.
export const samplePlan = (changes) => ({
  enough: true,
  ask: "",
  kind: "app",
  title: "A dog-walking app",
  screens: [{ name: "Book a walk", text: "Pick a day and a walker." }],
  features: [{ name: "Bookings", tag: "Core" }],
  package: PLAN_PACKAGES.app[0].title,
  why: "It fits.",
  timeline: [{ step: "Plan", text: "Agree the scope", time: "1–2 weeks", weeks: 2 }],
  total: "About 8 weeks",
  questions: ["How many walkers?"],
  ...changes,
});
