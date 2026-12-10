const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

export function parseIsoDate(value) {
  if (typeof value !== "string" || (!ISO_DATE_ONLY.test(value) && !ISO_DATE_TIME.test(value))) {
    return null;
  }
  const date = new Date(value);
  const calendarDay = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  if (
    Number.isNaN(date.getTime()) ||
    Number.isNaN(calendarDay.getTime()) ||
    calendarDay.toISOString().slice(0, 10) !== value.slice(0, 10)
  ) {
    return null;
  }
  return date;
}

export function pickTextFields(body, definitions, { partial = false, allowEmpty = false } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "A JSON object is required." };
  }

  const values = {};

  for (const [field, definition] of Object.entries(definitions)) {
    if (partial && !Object.hasOwn(body, field)) continue;
    if (!partial && !definition.required && !Object.hasOwn(body, field)) continue;

    const value = body[field];
    if (typeof value !== "string") {
      return { error: `${definition.label} must be a string.` };
    }

    const normalized = value.trim();
    if (definition.required && !normalized) {
      return { error: `${definition.label} is required.` };
    }
    if (normalized.length > definition.maxLength) {
      return {
        error: `${definition.label} must be at most ${definition.maxLength} characters.`,
      };
    }
    if (definition.email && normalized && !EMAIL_PATTERN.test(normalized)) {
      return { error: `Enter a valid ${definition.label.toLowerCase()}.` };
    }

    values[field] = definition.email ? normalized.toLowerCase() : normalized;
  }

  if (partial && !allowEmpty && Object.keys(values).length === 0) {
    return { error: "Provide at least one field to update." };
  }

  return { values };
}

export function isValidObjectId(value) {
  return /^[a-f\d]{24}$/i.test(value ?? "");
}

export function sendNotFound(response, message) {
  return response.status(404).json({ status: "error", message });
}
