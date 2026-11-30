const isValidDate = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
};

const parseOptionalDate = (value, fieldName) => {
  if (value === undefined || value === null || value === "") {
    return { value: null };
  }

  if (!isValidDate(value)) {
    return {
      error: `${fieldName} must be a valid date in YYYY-MM-DD format.`,
    };
  }

  return { value };
};

const isBlank = (v) => v === undefined || v === null || v === "";

const parseCoords = (lat, lng) => {
  const la = Number(lat);
  const lo = Number(lng);

  if (
    isBlank(lat) ||
    isBlank(lng) ||
    !Number.isFinite(la) ||
    !Number.isFinite(lo) ||
    la < -90 ||
    la > 90 ||
    lo < -180 ||
    lo > 180
  ) {
    return { error: "Invalid map coordinates." };
  }

  return { lat: la, lng: lo };
};

export const validateTripInput = (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "A trip request body is required." };
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  const destination =
    typeof body.destination === "string" ? body.destination.trim() : "";

  const visibility = body.visibility ?? "private";

  if (!title || title.length > 120) {
    return {
      error: "Trip title is required and must be 120 characters or fewer.",
    };
  }

  if (!destination || destination.length > 255) {
    return {
      error: "Destination is required and must be 255 characters or fewer.",
    };
  }

  if (!["private", "public"].includes(visibility)) {
    return {
      error: "Visibility must be either private or public.",
    };
  }

  const startDate = parseOptionalDate(body.startDate, "Start date");

  if (startDate.error) {
    return { error: startDate.error };
  }

  const endDate = parseOptionalDate(body.endDate, "End date");

  if (endDate.error) {
    return { error: endDate.error };
  }

  if (
    startDate.value &&
    endDate.value &&
    endDate.value < startDate.value
  ) {
    return {
      error: "End date must be on or after the start date.",
    };
  }

  const value = {
    title,
    destination,
    startDate: startDate.value,
    endDate: endDate.value,
    visibility,
  };

  // Optional map location (Google Maps)
  const hasCoords = ![body.destLat, body.destLng].every(isBlank);

  if (hasCoords) {
    const coords = parseCoords(body.destLat, body.destLng);

    if (coords.error) {
      return { error: coords.error };
    }

    value.destLat = coords.lat;
    value.destLng = coords.lng;
    value.placeId =
      typeof body.placeId === "string" ? body.placeId : null;
  }

  // Optional cover image
  if (!isBlank(body.coverImage)) {
    if (
      typeof body.coverImage !== "string" ||
      !/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(body.coverImage) ||
      body.coverImage.length > 700000
    ) {
      return {
        error:
          "The cover image must be a PNG, JPG, WEBP or GIF under about 500 KB.",
      };
    }

    value.coverImage = body.coverImage;
  }

  return { value };
};

/**
 * Validate a PARTIAL trip update (PUT /api/trips/:tripId).
 * Accepts the same camelCase fields as creation and returns database column names.
 */
export const validateTripUpdate = (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "A trip request body is required." };
  }

  const updates = {};

  if (body.title !== undefined) {
    const title =
      typeof body.title === "string" ? body.title.trim() : "";

    if (!title || title.length > 120) {
      return {
        error:
          "Trip title is required and must be 120 characters or fewer.",
      };
    }

    updates.title = title;
  }

  if (body.destination !== undefined) {
    const destination =
      typeof body.destination === "string"
        ? body.destination.trim()
        : "";

    if (!destination || destination.length > 255) {
      return {
        error:
          "Destination is required and must be 255 characters or fewer.",
      };
    }

    updates.destination = destination;
  }

  if (body.visibility !== undefined) {
    if (!["private", "public"].includes(body.visibility)) {
      return {
        error: "Visibility must be either private or public.",
      };
    }

    updates.visibility = body.visibility;
  }

  if (body.startDate !== undefined) {
    const startDate = parseOptionalDate(
      body.startDate,
      "Start date"
    );

    if (startDate.error) {
      return { error: startDate.error };
    }

    updates.start_date = startDate.value;
  }

  if (body.endDate !== undefined) {
    const endDate = parseOptionalDate(
      body.endDate,
      "End date"
    );

    if (endDate.error) {
      return { error: endDate.error };
    }

    updates.end_date = endDate.value;
  }

  if (
    body.destLat !== undefined ||
    body.destLng !== undefined
  ) {
    if (isBlank(body.destLat) && isBlank(body.destLng)) {
      updates.dest_lat = null;
      updates.dest_lng = null;
    } else {
      const coords = parseCoords(
        body.destLat,
        body.destLng
      );

      if (coords.error) {
        return { error: coords.error };
      }

      updates.dest_lat = coords.lat;
      updates.dest_lng = coords.lng;
    }
  }

  if (body.placeId !== undefined) {
    updates.place_id =
      typeof body.placeId === "string" && body.placeId
        ? body.placeId
        : null;
  }

  if (Object.keys(updates).length === 0) {
    return { error: "No changes were provided." };
  }

  if (
    updates.start_date &&
    updates.end_date &&
    updates.end_date < updates.start_date
  ) {
    return {
      error: "End date must be on or after the start date.",
    };
  }

  return { value: updates };
};