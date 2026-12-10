import { useState } from "react";
import AppLink from "./AppLink.jsx";
import TextField from "./TextField.jsx";

export const CONTRACT_STATUSES = ["active", "renewed", "expired", "cancelled"];

function clientIdOf(contract) {
  return typeof contract?.client === "object" ? contract.client?._id || "" : contract?.client || "";
}

function dateForInput(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validate(values) {
  const errors = {};
  if (!values.contractName.trim()) errors.contractName = "Contract name is required.";
  else if (values.contractName.trim().length > 200) errors.contractName = "Use 200 characters or fewer.";
  if (!values.client) errors.client = "Choose a client for this contract.";

  for (const [field, label] of [["startDate", "Start date"], ["endDate", "End date"], ["renewalDate", "Renewal date"]]) {
    if (!values[field]) errors[field] = `${label} is required.`;
    else if (!isValidDate(values[field])) errors[field] = `Enter a valid ${label.toLowerCase()}.`;
  }
  if (!errors.startDate && !errors.endDate && values.endDate < values.startDate) {
    errors.endDate = "End date must be on or after the start date.";
  }
  if (!errors.startDate && !errors.renewalDate && values.renewalDate < values.startDate) {
    errors.renewalDate = "Renewal date must be on or after the start date.";
  }

  if (values.value.trim() === "") errors.value = "Contract value is required. Use 0 if it has no value.";
  else if (!Number.isFinite(Number(values.value)) || Number(values.value) < 0) errors.value = "Contract value must be a non-negative number.";
  if (!CONTRACT_STATUSES.includes(values.status)) errors.status = "Choose a valid contract status.";
  return errors;
}

function statusLabel(status) {
  return status ? status.charAt(0).toUpperCase() + status.slice(1) : "Active";
}

export default function ContractForm({ initialContract, clients, clientsLoading, clientsError, isSubmitting, formError, onRetryClients, onCancel, onSubmit }) {
  const [values, setValues] = useState({
    contractName: initialContract?.contractName || "",
    client: clientIdOf(initialContract),
    startDate: dateForInput(initialContract?.startDate),
    endDate: dateForInput(initialContract?.endDate),
    renewalDate: dateForInput(initialContract?.renewalDate),
    value: initialContract?.value === undefined ? "" : String(initialContract.value),
    status: initialContract?.status || "active",
  });
  const [errors, setErrors] = useState({});
  const isEditing = Boolean(initialContract);
  const clientOptions = [...clients];
  const initialClient = initialContract?.client;
  if (initialClient && typeof initialClient === "object" && initialClient._id && !clientOptions.some((client) => client._id === initialClient._id)) {
    clientOptions.unshift(initialClient);
  }

  function update(event) {
    const { name, value } = event.target;
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: "" }));
  }

  function submit(event) {
    event.preventDefault();
    const nextErrors = validate(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    onSubmit({
      contractName: values.contractName.trim(),
      client: values.client,
      startDate: values.startDate,
      endDate: values.endDate,
      renewalDate: values.renewalDate,
      value: Number(values.value),
      status: values.status,
    });
  }

  return (
    <form className="record-form contract-form" onSubmit={submit} noValidate>
      {formError && <div className="record-form-alert" role="alert">{formError}</div>}
      {clientsError && <div className="contract-form-client-error" role="alert"><span>{clientsError}</span><button type="button" onClick={onRetryClients}>Retry client list</button></div>}
      {clients.length === 0 && !clientsError && !clientsLoading && !initialClient && <div className="contract-form-client-note">Contracts need a client. <AppLink href="/clients">Add a client first</AppLink>.</div>}
      <div className="contract-form-grid">
        <TextField id="contract-name" name="contractName" label="Contract name" placeholder="Annual design retainer" value={values.contractName} onChange={update} error={errors.contractName} maxLength={200} autoFocus required />
        <div className={`field ${errors.client ? "field-invalid" : ""}`}>
          <label htmlFor="contract-client">Client</label>
          <select id="contract-client" name="client" value={values.client} onChange={update} aria-invalid={Boolean(errors.client)} aria-describedby={errors.client ? "contract-client-error" : undefined} disabled={Boolean(clientsError) && clientOptions.length === 0} required>
            <option value="">Choose a client</option>
            {clientOptions.map((client) => <option value={client._id} key={client._id}>{client.companyName || "Client"}</option>)}
          </select>
          {errors.client && <span className="field-message" id="contract-client-error">{errors.client}</span>}
          {clientsLoading && <span className="field-hint">Loading workspace clients…</span>}
          {clientsError && <span className="field-hint">A previously linked client remains available while the client list retries.</span>}
        </div>
        <TextField id="contract-value" name="value" type="number" label="Contract value" placeholder="0" value={values.value} onChange={update} error={errors.value} min="0" step="0.01" inputMode="decimal" required />
        <div className={`field ${errors.status ? "field-invalid" : ""}`}>
          <label htmlFor="contract-status">Status</label>
          <select id="contract-status" name="status" value={values.status} onChange={update} aria-invalid={Boolean(errors.status)} aria-describedby={errors.status ? "contract-status-error" : undefined}>
            {CONTRACT_STATUSES.map((status) => <option value={status} key={status}>{statusLabel(status)}</option>)}
          </select>
          {errors.status && <span className="field-message" id="contract-status-error">{errors.status}</span>}
        </div>
        <TextField id="contract-start-date" name="startDate" type="date" label="Start date" value={values.startDate} onChange={update} error={errors.startDate} required />
        <TextField id="contract-end-date" name="endDate" type="date" label="End date" value={values.endDate} onChange={update} error={errors.endDate} required />
        <TextField id="contract-renewal-date" name="renewalDate" type="date" label="Renewal date" value={values.renewalDate} onChange={update} error={errors.renewalDate} required />
      </div>
      <div className="record-form-actions">
        <button className="secondary-button" type="button" onClick={onCancel} disabled={isSubmitting}>Cancel</button>
        <button className="primary-button" type="submit" disabled={isSubmitting || clientsLoading || (clientOptions.length === 0 && !values.client)}>
          {isSubmitting ? <><span className="spinner" /> Saving…</> : isEditing ? "Save changes" : "Create contract"}
        </button>
      </div>
    </form>
  );
}
