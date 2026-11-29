import test from "node:test";
import assert from "node:assert/strict";
import { validateTripInput } from "../src/utils/tripValidation.js";

test("validates and normalizes the trip creation fields", () => {
  const result = validateTripInput({
    title: "  Nuwara Trip ",
    destination: " Nuwara, Sri Lanka ",
    startDate: "2026-12-01",
    endDate: "2026-12-05",
    visibility: "private",
  });

  assert.deepEqual(result, {
    value: {
      title: "Nuwara Trip",
      destination: "Nuwara, Sri Lanka",
      startDate: "2026-12-01",
      endDate: "2026-12-05",
      visibility: "private",
    },
  });
});

test("defaults visibility and permits omitted dates", () => {
  const result = validateTripInput({
    title: "Ella weekend getaway",
    destination: "Ella, Sri Lanka",
  });

  assert.equal(result.value.visibility, "private");
  assert.equal(result.value.startDate, null);
  assert.equal(result.value.endDate, null);
});

test("rejects invalid date ranges and unsupported visibility", () => {
  assert.match(
    validateTripInput({
      title: "Trip",
      destination: "Ella",
      startDate: "2026-12-05",
      endDate: "2026-12-01",
    }).error,
    /End date/,
  );

  assert.match(
    validateTripInput({
      title: "Trip",
      destination: "Ella",
      visibility: "friends",
    }).error,
    /Visibility/,
  );
});
