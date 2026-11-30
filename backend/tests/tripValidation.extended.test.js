import test from "node:test";
import assert from "node:assert/strict";
import {
  validateTripInput,
  validateTripUpdate,
} from "../src/utils/tripValidation.js";

test("create: optional map location is accepted and validated", () => {
  const ok = validateTripInput({
    title: "Ella",
    destination: "Ella",
    destLat: 6.87,
    destLng: 81.05,
    placeId: "abc",
  });

  assert.equal(ok.value.destLat, 6.87);
  assert.equal(ok.value.destLng, 81.05);
  assert.equal(ok.value.placeId, "abc");

  assert.match(
    validateTripInput({
      title: "Ella",
      destination: "Ella",
      destLat: 999,
      destLng: 0,
    }).error,
    /coordinates/
  );

  assert.match(
    validateTripInput({
      title: "Ella",
      destination: "Ella",
      destLat: 6,
    }).error,
    /coordinates/
  );

  // No map fields -> result has no map keys
  assert.equal(
    "destLat" in
      validateTripInput({
        title: "Ella",
        destination: "Ella",
      }).value,
    false
  );
});

test("update: partial changes become database columns", () => {
  const r = validateTripUpdate({
    title: "  New title ",
    startDate: "2026-12-01",
    destLat: 6.9,
    destLng: 80.7,
  });

  assert.deepEqual(r.value, {
    title: "New title",
    start_date: "2026-12-01",
    dest_lat: 6.9,
    dest_lng: 80.7,
  });
});

test("update: rejects empty, invalid and out-of-order input", () => {
  assert.match(validateTripUpdate({}).error, /No changes/);

  assert.match(
    validateTripUpdate({ title: "   " }).error,
    /title/i
  );

  assert.match(
    validateTripUpdate({ visibility: "friends" }).error,
    /Visibility/
  );

  assert.match(
    validateTripUpdate({ startDate: "2026-02-30" }).error,
    /Start date/
  );

  assert.match(
    validateTripUpdate({
      startDate: "2026-12-05",
      endDate: "2026-12-01",
    }).error,
    /End date/
  );
});

test("update: blank coordinates clear the map pin", () => {
  assert.deepEqual(
    validateTripUpdate({
      destLat: null,
      destLng: null,
    }).value,
    {
      dest_lat: null,
      dest_lng: null,
    }
  );
});

test("create: accepts a small image data URL as cover image", async () => {
  const { validateTripInput } = await import(
    "../src/utils/tripValidation.js"
  );

  const ok = validateTripInput({
    title: "Ella",
    destination: "Ella",
    coverImage: "data:image/jpeg;base64,/9j/4AAQ",
  });

  assert.equal(ok.error, undefined);
  assert.equal(
    ok.value.coverImage,
    "data:image/jpeg;base64,/9j/4AAQ"
  );
});

test("create: rejects a cover image that is not an image data URL", async () => {
  const { validateTripInput } = await import(
    "../src/utils/tripValidation.js"
  );

  const bad = validateTripInput({
    title: "Ella",
    destination: "Ella",
    coverImage: "https://example.com/x.jpg",
  });

  assert.match(bad.error, /cover image/i);
});