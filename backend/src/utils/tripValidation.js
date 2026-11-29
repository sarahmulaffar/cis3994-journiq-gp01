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
    return { error: `${fieldName} must be a valid date in YYYY-MM-DD format.` };
  }

  return { value };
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
    return { error: "Visibility must be either private or public." };
  }

  const startDate = parseOptionalDate(body.startDate, "Start date");
  if (startDate.error) {
    return { error: startDate.error };
  }

  const endDate = parseOptionalDate(body.endDate, "End date");
  if (endDate.error) {
    return { error: endDate.error };
  }

  if (startDate.value && endDate.value && endDate.value < startDate.value) {
    return { error: "End date must be on or after the start date." };
  }

  return {
    value: {
      title,
      destination,
      startDate: startDate.value,
      endDate: endDate.value,
      visibility,
    },
  };
};
