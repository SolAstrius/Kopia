import assert from "node:assert/strict";
import test from "node:test";
import { CampusNetAvailability, isCampusNetUnavailable } from "../src/api/campusnet-availability.ts";
const outage = { code: "CAMPUSNET_UNAVAILABLE", status: 503 };
test("one transient outage stays local; a repeated outage notifies the UI and stops a burst", () => {
  const state = new CampusNetAvailability();
  let updates = 0;
  const unsubscribe = state.subscribe(() => updates++);
  state.failure(state.begin(), outage);
  assert.equal(state.snapshot().unavailable, false);
  assert.ok(state.begin());
  state.failure(state.begin(), outage);
  assert.equal(state.snapshot().unavailable, true);
  assert.ok(state.snapshot().retryAt > Date.now() + 59000);
  for (let i = 0; i < 50; i++) assert.equal(state.begin(), null);
  assert.equal(updates, 1);
  unsubscribe();
});
test("a manual recovery probe bypasses cooldown but only success removes the banner", () => {
  const state = new CampusNetAvailability();
  state.failure(state.begin(), outage);
  state.failure(state.begin(), outage);
  const since = state.snapshot().since;
  state.failure(state.begin(true), outage);
  assert.equal(state.snapshot().since, since);
  const probe = state.begin(true);
  assert.ok(probe);
  assert.equal(state.snapshot().unavailable, true);
  state.success(probe);
  assert.equal(state.snapshot().unavailable, false);
  assert.ok(state.begin());
});
test("late failures do not undo a newer successful recovery; late successes do not hide a newer outage", () => {
  const state = new CampusNetAvailability();
  const old = state.begin(),
    fresh = state.begin();
  state.success(fresh);
  state.failure(old, outage);
  assert.equal(state.snapshot().unavailable, false);
  const earlier = state.begin(),
    later = state.begin();
  state.failure(later, outage);
  state.success(earlier);
  assert.equal(state.snapshot().unavailable, false);
  const newest = state.begin();
  state.failure(newest, outage);
  assert.equal(state.snapshot().unavailable, true);
});
test("only an upstream CampusNet outage is classified as an outage", () => {
  const state = new CampusNetAvailability();
  for (const error of [
    { code: "SESSION_EXPIRED" },
    { code: "CAMPUSNET_PAGE_CHANGED" },
    { code: "NETWORK_TIMEOUT" },
    { code: "NETWORK_ERROR" },
    new DOMException("cancelled", "AbortError"),
  ]) {
    assert.equal(isCampusNetUnavailable(error), false);
    state.failure(state.begin(), error);
  }
  assert.equal(state.snapshot().unavailable, false);
  assert.equal(isCampusNetUnavailable(outage), true);
});
