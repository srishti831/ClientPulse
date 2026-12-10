import Activity from "../models/Activity.js";

const RECORD_LABELS = {
  client: "Client",
  contact: "Contact",
  deal: "Deal",
  followUp: "Follow-up",
  contract: "Contract",
};

const AUDITABLE_FIELDS = {
  client: new Set([
    "companyName",
    "email",
    "phoneNumber",
    "website",
    "address",
    "contractRenewalDate",
    "assignedEmployees",
  ]),
  contact: new Set(["name", "email", "phoneNumber", "jobTitle"]),
  deal: new Set(["title", "client", "dealValue", "expectedClosingDate", "status", "assignedEmployees"]),
  followUp: new Set(["title", "notes", "dueDate", "status", "assignedEmployees"]),
  contract: new Set([
    "contractName",
    "client",
    "startDate",
    "endDate",
    "renewalDate",
    "value",
    "status",
  ]),
};

function defaultDescription(recordType, actionType) {
  return `${RECORD_LABELS[recordType]} ${actionType}.`;
}

export async function recordActivity({
  workspace,
  performedBy,
  actionType,
  recordType,
  recordId,
  changedFields = [],
  description,
  details,
}) {
  const allowedFields = AUDITABLE_FIELDS[recordType];
  const safeChangedFields = [...new Set(changedFields)].filter((field) =>
    allowedFields?.has(field),
  );

  return Activity.create({
    workspace,
    performedBy,
    actionType,
    recordType,
    recordId,
    description: description ?? defaultDescription(recordType, actionType),
    changedFields: safeChangedFields,
    ...(typeof details === "string" && details.trim() ? { details: details.trim() } : {}),
  });
}
