import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { samplePlan } from "./samplePlan";

// The estimator's routes with Claude, Resend and Redis replaced, so nothing leaves the machine.

const create = vi.fn();
const send = vi.fn();
const limit = vi.fn();

vi.mock("@anthropic-ai/sdk", () => {
  class Anthropic {
    beta = { messages: { create } };
  }
  Anthropic.APIError = class extends Error {};
  return { default: Anthropic };
});
vi.mock("resend", () => ({
  Resend: class {
    emails = { send };
  },
}));
vi.mock("@upstash/redis", () => ({ Redis: class {} }));
vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: class {
    static slidingWindow() {}
    limit = limit;
  },
}));

const IDEA = "An app for a small dog-walking business where owners book walks.";
const answer = (plan) => ({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(plan) }] });

const post = async (path, body) => {
  const { POST } = await (path === "estimate" ? import("../app/api/estimate/route") : import("../app/api/estimate/send/route"));
  const response = await POST(
    new Request("http://localhost/api", {
      method: "POST",
      headers: { "x-forwarded-for": "203.0.113.7" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    })
  );
  return { status: response.status, body: await response.json() };
};

const useRedis = () => {
  vi.stubEnv("KV_REST_API_URL", "https://redis.example");
  vi.stubEnv("KV_REST_API_TOKEN", "test");
};

beforeEach(() => {
  vi.resetModules(); // a fresh in-memory count, and the Redis settings read again
  vi.resetAllMocks();
  for (const name of ["KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"]) vi.stubEnv(name, "");
  vi.stubEnv("RESEND_API_KEY", "test");
  vi.spyOn(console, "error").mockImplementation(() => {});
  create.mockImplementation(async () => answer(samplePlan()));
  send.mockResolvedValue({ error: null });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/estimate", () => {
  it("answers with the plan", async () => {
    const { status, body } = await post("estimate", { kind: "app", idea: IDEA });
    expect(status).toBe(200);
    expect(body.plan.title).toBe("A dog-walking app");
  });

  it.each([["not JSON"], [{}], [{ idea: "An app" }]])("answers 400 to %j without calling Claude", async (sent) => {
    expect((await post("estimate", sent)).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it("asks for more when the idea is too vague", async () => {
    create.mockResolvedValue(answer(samplePlan({ enough: false, ask: "Who uses it?" })));
    expect((await post("estimate", { idea: IDEA })).body).toEqual({ more: "Who uses it?" });
  });

  it("answers 502 when Claude fails", async () => {
    create.mockRejectedValue(new Error("down"));
    expect((await post("estimate", { idea: IDEA })).status).toBe(502);
  });

  it("answers 429 after five plans from one visitor", async () => {
    for (let i = 0; i < 5; i++) expect((await post("estimate", { idea: IDEA })).status).toBe(200);
    expect(await post("estimate", { idea: IDEA })).toEqual({ status: 429, body: { limit: true } });
    expect(create).toHaveBeenCalledTimes(5);
  });

  it("answers 429 when Redis says the limit is reached", async () => {
    useRedis();
    limit.mockResolvedValue({ success: false });
    expect((await post("estimate", { idea: IDEA })).status).toBe(429);
    expect(create).not.toHaveBeenCalled();
  });

  it("still answers, and still limits, when Redis is down", async () => {
    useRedis();
    limit.mockRejectedValue(new TypeError("fetch failed"));
    for (let i = 0; i < 5; i++) expect((await post("estimate", { idea: IDEA })).status).toBe(200);
    expect((await post("estimate", { idea: IDEA })).status).toBe(429);
  });
});

describe("POST /api/estimate/send", () => {
  const good = (changes) => ({ email: "visitor@example.com", idea: IDEA, plan: samplePlan(), consent: true, ...changes });

  it("emails Majid Tech, then the visitor", async () => {
    expect((await post("send", good())).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0].replyTo).toBe("visitor@example.com");
    expect(send.mock.calls[1][0].to).toEqual(["visitor@example.com"]);
  });

  it.each([
    ["no consent", { consent: false }],
    ["consent that isn't true", { consent: "yes" }],
    ["a bad email", { email: "visitor" }],
    ["no idea", { idea: " " }],
    ["a plan that isn't one", { plan: { title: "Hi" } }],
  ])("answers 400 to %s and emails no one", async (_, changes) => {
    expect((await post("send", good(changes))).status).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });

  it("escapes the idea in both emails", async () => {
    await post("send", good({ idea: "<script>alert(1)</script>" }));
    for (const [email] of send.mock.calls) expect(email.html).not.toContain("<script>");
  });

  it("answers 502 when the email to Majid Tech fails", async () => {
    send.mockResolvedValue({ error: { message: "down" } });
    expect((await post("send", good())).status).toBe(502);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("answers 429 after three sends from one visitor", async () => {
    for (let i = 0; i < 3; i++) expect((await post("send", good())).status).toBe(200);
    expect((await post("send", good())).status).toBe(429);
    expect(send).toHaveBeenCalledTimes(6);
  });
});
