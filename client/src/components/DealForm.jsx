import { useState } from "react";
import AppLink from "./AppLink.jsx";
import TextField from "./TextField.jsx";

export const DEAL_STAGES = [
  "new lead",
  "contacted",
  "qualified",
  "proposal sent",
  "negotiation",
  "won",
  "lost",
];

function stageLabel(stage) {
  return stage.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function dateForInput(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function validate(values, canAssignEmployees, isManager) {
  const errors = {};
  if (!values.title.trim()) errors.title = "Deal title is required.";
  else if (values.title.trim().length > 200) errors.title = "Use 200 characters or fewer.";
  if (!values.client) errors.client = "Choose a client for this deal.";
  if (!values.dealValue.trim()) errors.dealValue = "Enter a deal value. Use 0 if it has no estimated value.";
  else if (!Number.isFinite(Number(values.dealValue)) || Number(values.dealValue) < 0) errors.dealValue = "Deal value must be a non-negative number.";
  if (!values.expectedClosingDate) errors.expectedClosingDate = "Expected closing date is required.";
  else if (Number.isNaN(new Date(values.expectedClosingDate).getTime())) errors.expectedClosingDate = "Enter a valid expected closing date.";
  if (!DEAL_STAGES.includes(values.status)) errors.status = "Choose a valid deal stage.";
  if (canAssignEmployees && isManager && values.assignedEmployees.length === 0) errors.assignedEmployees = "Assign this deal to at least one team employee.";
  return errors;
}

function clientIdOf(deal) {
  return typeof deal?.client === "object" ? deal.client?._id : deal?.client;
}

function employeeIds(value) {
  return Array.isArray(value) ? value.map((employee) => typeof employee === "string" ? employee : employee?._id).filter(Boolean) : [];
}

export default function DealForm({ initialDeal, clients, initialClientId = "", employees = [], currentUserId = "", canAssignEmployees = false, isManager = false, isSubmitting, formError, clientError, onRetryClients, onCancel, onSubmit }) {
  const existingAssignments = employeeIds(initialDeal?.assignedEmployees);
  const [values, setValues] = useState({
    title: initialDeal?.title || "",
    client: clientIdOf(initialDeal) || initialClientId || "",
    dealValue: initialDeal?.dealValue === undefined ? "" : String(initialDeal.dealValue),
    expectedClosingDate: dateForInput(initialDeal?.expectedClosingDate),
    status: initialDeal?.status || "new lead",
    assignedEmployees: existingAssignments.length ? existingAssignments : (!initialDeal && isManager && currentUserId ? [currentUserId] : []),
  });
  const [errors, setErrors] = useState({});
  const [assignmentChanged, setAssignmentChanged] = useState(false);

  function update(event) {
    const { name, value } = event.target;
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: "" }));
  }

  function updateAssignments(event) {
    const assignedEmployees = Array.from(event.target.selectedOptions, (option) => option.value);
    setValues((current) => ({ ...current, assignedEmployees }));
    setAssignmentChanged(true);
    setErrors((current) => ({ ...current, assignedEmployees: "" }));
  }

  function submit(event) {
    event.preventDefault();
    const nextErrors = validate(values, canAssignEmployees, isManager);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    const payload = {
      title: values.title.trim(),
      client: values.client,
      dealValue: Number(values.dealValue),
      expectedClosingDate: values.expectedClosingDate,
      status: values.status,
    };
    if (canAssignEmployees && (!initialDeal || assignmentChanged)) payload.assignedEmployees = values.assignedEmployees;
    onSubmit(payload);
  }

  return (
    <form className="record-form deal-form" onSubmit={submit} noValidate>
      {formError && <div className="record-form-alert" role="alert">{formError}</div>}
      {clientError && <div className="deal-form-client-error" role="alert"><span>{clientError}</span><button type="button" onClick={onRetryClients}>Retry client list</button></div>}
      {clients.length === 0 && !clientError && <div className="deal-form-client-note">Deals need a client. <AppLink href="/clients">Add a client first</AppLink></div>}
      <div className="deal-form-grid">
        <TextField id="deal-title" name="title" label="Deal title" placeholder="Website redesign" value={values.title} onChange={update} error={errors.title} maxLength={200} autoFocus required />
        <div className={`field ${errors.client ? "field-invalid" : ""}`}>
          <label htmlFor="deal-client">Client</label>
          <select id="deal-client" name="client" value={values.client} onChange={update} aria-invalid={Boolean(errors.client)} aria-describedby={errors.client ? "deal-client-error" : undefined} disabled={clients.length === 0 || Boolean(clientError)} required>
            <option value="">Choose a client</option>
            {clients.map((client) => <option value={client._id} key={client._id}>{client.companyName}</option>)}
          </select>
          {errors.client && <span className="field-message" id="deal-client-error">{errors.client}</span>}
        </div>
        <TextField id="deal-value" name="dealValue" type="number" label="Deal value" placeholder="0" value={values.dealValue} onChange={update} error={errors.dealValue} min="0" step="0.01" inputMode="decimal" required />
        <TextField id="deal-close-date" name="expectedClosingDate" type="date" label="Expected closing date" value={values.expectedClosingDate} onChange={update} error={errors.expectedClosingDate} required />
        <div className={`field ${errors.status ? "field-invalid" : ""}`}>
          <label htmlFor="deal-stage">Stage</label>
          <select id="deal-stage" name="status" value={values.status} onChange={update} aria-invalid={Boolean(errors.status)} aria-describedby={errors.status ? "deal-stage-error" : undefined}>
            {DEAL_STAGES.map((stage) => <option value={stage} key={stage}>{stageLabel(stage)}</option>)}
          </select>
          {errors.status && <span className="field-message" id="deal-stage-error">{errors.status}</span>}
        </div>
        {canAssignEmployees && <div className={`field deal-assignment-field ${errors.assignedEmployees ? "field-invalid" : ""}`}>
          <label htmlFor="deal-assignees">Assigned employees {isManager ? <span>(required)</span> : <span>(optional)</span>}</label>
          <select id="deal-assignees" multiple value={values.assignedEmployees.filter((id) => employees.some((employee) => employee.id === id))} onChange={updateAssignments} aria-invalid={Boolean(errors.assignedEmployees)} aria-describedby={errors.assignedEmployees ? "deal-assignees-error" : "deal-assignees-hint"}>
            {employees.map((employee) => <option value={employee.id} key={employee.id}>{employee.name} · {employee.role}</option>)}
          </select>
          {errors.assignedEmployees ? <span className="field-message" id="deal-assignees-error">{errors.assignedEmployees}</span> : <span className="field-hint" id="deal-assignees-hint">{employees.length ? "Use Ctrl or Command to select more than one." : "No eligible employees are available yet."}</span>}
        </div>}
      </div>
      <div className="record-form-actions">
        <button className="secondary-button" type="button" onClick={onCancel} disabled={isSubmitting}>Cancel</button>
        <button className="primary-button" type="submit" disabled={isSubmitting || clients.length === 0 || Boolean(clientError)}>
          {isSubmitting ? <><span className="spinner" /> Saving…</> : initialDeal ? "Save changes" : "Add deal"}
        </button>
      </div>
    </form>
  );
}
