import assert from "node:assert/strict";
import test from "node:test";
import { cardValidity, validateSecandaCard, type SecandaTokens } from "./secanda-service.js";

test("card validity includes the last campus day in winter, summer and across DST", () => {
  for (const [day, lastMoment, nextDay] of [
    ["2026-01-15", "2026-01-15T22:59:59.999Z", "2026-01-15T23:00:00Z"],
    ["2026-07-15", "2026-07-15T21:59:59.999Z", "2026-07-15T22:00:00Z"],
    ["2026-03-29", "2026-03-29T21:59:59.999Z", "2026-03-29T22:00:00Z"],
  ]) {
    const person = { personId: 3, metadata: { ValidityEndDate: day } };
    assert.equal(cardValidity(person, { status: "Active" }, {}, Date.parse(lastMoment!)).valid, true);
    assert.equal(cardValidity(person, { status: "Active" }, {}, Date.parse(nextDay!)).status, "expired");
  }
  assert.equal(
    cardValidity(
      { personId: 3, metadata: { ValidityStartDate: "2026-01-16" } },
      { status: "Active" },
      {},
      Date.parse("2026-01-15T22:00:00Z"),
    ).status,
    "notYetValid",
  );
  assert.equal(
    cardValidity(
      { personId: 3, metadata: { CategoryName: "Guest" } },
      { status: "Active" },
      { selfActivationAllowed: true, defaultCategoryName: "Guest" },
    ).status,
    "needsActivation",
  );
  assert.equal(cardValidity({ personId: 3 }, { status: "Blocked" }, {}).valid, false);
});

test("Validate reads fresh SECANDA status, rejects another card and never reports success offline", async () => {
  const tokens: SecandaTokens = {
    accessToken: "fixture",
    refreshToken: "fixture",
    idToken: "fixture",
    expiresAt: Date.now() + 3600000,
    user: { id: "fixture", fullName: "Test", email: "test@example.invalid" },
  };
  const originalFetch = globalThis.fetch;
  const paths: string[] = [];
  globalThis.fetch = async (input) => {
    const path = new URL(String(input)).pathname;
    paths.push(path);
    if (path.endsWith("/Identifiers/expand"))
      return Response.json([
        {
          identifierId: 1,
          affiliations: [{ affiliationId: 2, persons: [{ personId: 3, media: [{ mediumId: 4, status: "Active" }] }] }],
        },
      ]);
    return Response.json([{ personId: 3, media: [{ mediumId: 4, status: "Blocked" }] }]);
  };
  try {
    const result = await validateSecandaCard(tokens, "1-2-3-4");
    assert.equal(result.validation.valid, false);
    assert.ok(paths[1]?.endsWith("/Persons/expand"));
    await assert.rejects(validateSecandaCard(tokens, "1-2-3-999"), /not linked/);
    globalThis.fetch = async () => {
      throw new Error("Offline");
    };
    await assert.rejects(validateSecandaCard(tokens, "1-2-3-4"), /Offline/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
