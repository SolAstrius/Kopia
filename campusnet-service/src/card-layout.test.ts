import assert from "node:assert/strict";
import test from "node:test";
import { secandaCardLayout, type SecandaTokens } from "./secanda-service.js";
const tokens: SecandaTokens = {
  accessToken: "test",
  refreshToken: "test",
  idToken: "test",
  expiresAt: Date.now() + 3600000,
  user: { id: "test", fullName: "Test", email: "test@example.invalid" },
};
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  "base64",
);
const graph = [
  { identifierId: 1, affiliations: [{ affiliationId: 213, persons: [{ personId: 3, media: [{ mediumId: 4 }] }] }] },
];
test("card preview requests both original SECANDA faces and preserves the exact image bytes", async () => {
  const original = globalThis.fetch;
  const paths: string[] = [];
  globalThis.fetch = async (input, options) => {
    const url = new URL(String(input));
    paths.push(url.pathname + url.search);
    if (url.pathname === "/api/v1/Identifiers/expand") return Response.json(graph);
    assert.equal((options?.headers as Record<string, string>).accept, "image/png");
    if (url.pathname.endsWith("/logo")) {
      assert.equal(url.searchParams.get("theme"), "Light");
      return new Response(png, { headers: { "content-type": "image/png" } });
    }
    assert.equal(url.searchParams.get("type"), "preview");
    return new Response(png, { headers: { "content-type": "image/png" } });
  };
  try {
    const { layout } = await secandaCardLayout(tokens, "1-213-3-4");
    for (const face of ["front", "back"] as const) {
      assert.equal(layout[face]?.uri, `data:image/png;base64,${png.toString("base64")}`);
      assert.equal(layout[face]?.width, 1);
      assert.equal(layout[face]?.height, 1);
    }
    assert.equal(layout.logo?.uri, `data:image/png;base64,${png.toString("base64")}`);
    assert.equal(paths.length, 4);
    assert.ok(paths.some((p) => p.endsWith("face=front&type=preview")));
    assert.ok(paths.some((p) => p.endsWith("face=back&type=preview")));
    assert.ok(paths.some((p) => p.endsWith("/logo?theme=Light")));
  } finally {
    globalThis.fetch = original;
  }
});
test("card images cannot be requested for an unlinked person or medium", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json(graph);
  };
  try {
    await assert.rejects(secandaCardLayout(tokens, "1-213-999-4"), { status: 404 });
    assert.equal(calls, 1);
    await assert.rejects(secandaCardLayout(tokens, "1-213-3-99"), { status: 404 });
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = original;
  }
});
test("an unavailable or invalid face does not discard the other real image", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/Identifiers/expand")) return Response.json(graph);
    return url.searchParams.get("face") === "front" ? new Response(png) : new Response("<html>Temporary outage</html>");
  };
  try {
    const { layout } = await secandaCardLayout(tokens, "1-213-3-4");
    assert.ok(layout.front);
    assert.equal(layout.back, undefined);
  } finally {
    globalThis.fetch = original;
  }
});
