import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import test from "node:test";
import { Token, publicVerif } from "@cloudflare/privacypass-ts";
import { blindPublicationRequests, finalizePublicationTokens } from "../src/confessions/privacy-pass.ts";

test("a persisted blind batch can be finalized after a restart", async () => {
  const { BLIND_RSA, BlindRSAMode, Issuer, Origin, TokenRequest, getPublicKeyBytes } = publicVerif;
  const mode = BlindRSAMode.PSS;
  const issuerName = "confessions.test";
  const { privateKey, publicKey } = await Issuer.generateKey(mode, {
    modulusLength: 2048,
    publicExponent: Uint8Array.of(1, 0, 1),
  });
  const issuer = new Issuer(mode, issuerName, privateKey, publicKey);
  const origin = new Origin(mode, [issuerName]);
  const challenge = origin.createTokenChallenge(issuerName, new Uint8Array(32)).serialize();
  const encode = (input) => Buffer.from(input).toString("base64url");
  const decode = (input) => Uint8Array.from(Buffer.from(input, "base64url"));
  const config = {
    day: "2026-12-07",
    challenge: encode(challenge),
    issuerKey: encode(await getPublicKeyBytes(publicKey)),
    quota: 2,
  };

  const batch = JSON.parse(JSON.stringify(await blindPublicationRequests(config)));
  assert.notEqual(batch[0].request, batch[1].request);
  const signatures = await Promise.all(
    batch.map(async ({ request }) =>
      encode((await issuer.issue(TokenRequest.deserialize(BLIND_RSA, decode(request)))).serialize()),
    ),
  );
  const tokens = await finalizePublicationTokens(config, batch, signatures);
  assert.notEqual(tokens[0], tokens[1]);
  for (const token of tokens) {
    assert.ok(await origin.verify(Token.deserialize(BLIND_RSA, decode(token)), publicKey));
  }
  await assert.rejects(finalizePublicationTokens(config, batch, signatures.reverse()));
});
