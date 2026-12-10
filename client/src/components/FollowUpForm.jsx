import { useState } from "react";
import AppLink from "./AppLink.jsx";
import TextField from "./TextField.jsx";

function dateForInput(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function targetFor(followUp) {
  if (followUp?.client) return { type: "client", id: followUp.client._id, label: followUp.client.companyName };
  if (followUp?.deal) return { type: "deal", id: followUp.deal._id, label: followUp.deal.title };
  return { type: "client", id: "", label: "Linked record unavailable" };
}

function validate(values, isEditing, canAssignEmployees, isManager) {
  const errors = {};
  if (!values.title.trim()) errors.title = "Title is required.";
  else if (values.title.trim().length > 200) errors.title = "Use 200 characters or fewer.";
  if (!values.dueDate) errors.dueDate = "Due date is required.";
  else if (Number.isNaN(new Date(values.dueDate).getTime())) errors.dueDate = "Enter a valid due date.";
  if (!isEditing && !values.targetId) errors.targetId = "Choose a client or deal.";
  if (!["pending", "completed"].includes(values.status)) errors.status = "Choose a valid status.";
  if (values.notes.length > 5000) errors.notes = "Notes must be 5,000 characters or fewer.";
  if (canAssignEmployees && isManager && values.assignedEmployees.length === 0) errors.assignedEmployees = "Assign this follow-up to at least one team employee.";
  return errors;
}

function employeeIds(value) {
  return Array.isArray(value) ? value.map((employee) => typeof employee === "string" ? employee : employee?._id).filter(Boolean) : [];
}

export default function FollowUpForm({ initialFollowUp, clients, deals, clientsLoading, dealsLoading, clientsError, dealsError, employees = [], currentUserId = "", canAssignEmployees = false, isManager = false, isSubmitting, formError, onRetryClients, onRetryDeals, onCancel, onSubmit }) {
  const initialTarget = targetFor(initialFollowUp);
  const isEditing = Boolean(initialFollowUp);
  const [values, setValues] = useState({
    title: initialFollowUp?.title || "",
    notes: initialFollowUp?.notes || "",
    dueDate: dateForInput(initialFollowUp?.dueDate),
    status: initialFollowUp?.status || "pending",
    targetType: initialFollowUp ? initialTarget.type : "client",
    targetId: initialFollowUp ? initialTarget.id || "" : "",
    assignedEmployees: employeeIds(initialFollowUp?.assignedEmployees).length ? employeeIds(initialFollowUp?.assignedEmployees) : (!initialFollowUp && isManager && currentUserId ? [currentUserId] : []),
  });
  const [errors, setErrors] = useState({});
  const [assignmentChanged, setAssignmentChanged] = useState(false);
  const targetError = isEditing ? "" : values.targetType === "client" ? clientsError : dealsError;
  const targetOptions = values.targetType === "client" ? clients : deals;
  const targetLoading = isEditing ? false : values.targetType === "client" ? clientsLoading : dealsLoading;

  function update(event) {
    const { name, value } = event.target;
    setValues((current) => ({
      ...current,
      [name]: value,
      ...(name === "targetType" ? { targetId: "" } : {}),
    }));
    setErrors((current) => ({ ...current, [name]: "", ...(name === "targetType" ? { targetId: "" } : {}) }));
  }

  function updateAssignments(event) {
    const assignedEmployees = Array.from(event.target.selectedOptions, (option) => option.value);
    setValues((current) => ({ ...current, assignedEmployees }));
    setAssignmentChanged(true);
    setErrors((current) => ({ ...current, assignedEmployees: "" }));
  }

  function submit(event) {
    event.preventDefault();
    const nextErrors = validate(values, isEditing, canAssignEmployees, isManager);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    const payload = {
      title: values.title.trim(),
      notes: values.notes.trim(),
      dueDate: values.dueDate,
      status: values.status,
      ...(!isEditing ? { [values.targetType]: values.targetId } : {}),
    };
    if (canAssignEmployees && (!isEditing || assignmentChanged)) payload.assignedEmployees = values.assignedEmployees;
    onSubmit(payload);
  }

  return (
    <form className="record-form follow-up-form" onSubmit={submit} noValidate>
      {formError && <div className="record-form-alert" role="alert">{formError}</div>}
      <div className="follow-up-form-grid">
        <TextField id="follow-up-title" name="title" label="Title" placeholder="Send revised proposal" value={values.title} onChange={update} error={errors.title} maxLength={200} autoFocus required />
        <TextField id="follow-up-due-date" name="dueDate" type="date" label="Due date" value={values.dueDate} onChange={update} error={errors.dueDate} required />
        {isEditing ? (
          <div className="follow-up-linked-record"><span className="follow-up-field-label">Linked record</span><strong>{initialTarget.type === "client" ? "Client" : "Deal"}: {initialTarget.label}</strong><small>This link is fixed after creation.</small></div>
        ) : (
          <>
            <div className="field">
              <label htmlFor="follow-up-target-type">Link to</label>
              <select id="follow-up-target-type" name="targetType" value={values.targetType} onChange={update}>
                <option value="client">Client</option>
                <option value="deal">Deal</option>
              </select>
            </div>
            <div className={`field ${errors.targetId ? "field-invalid" : ""}`}>
              <label htmlFor="follow-up-target">{values.targetType === "client" ? "Client" : "Deal"}</label>
              <select id="follow-up-target" name="targetId" value={values.targetId} onChange={update} disabled={Boolean(targetError)} aria-invalid={Boolean(errors.targetId)} aria-describedby={errors.targetId ? "follow-up-target-error" : undefined} required>
                <option value="">Choose {values.targetType === "client" ? "a client" : "a deal"}</option>
                {targetOptions.map((target) => <option value={target._id} key={target._id}>{values.targetType === "client" ? target.companyName : target.title}</option>)}
              </select>
              {errors.targetId && <span className="field-message" id="follow-up-target-error">{errors.targetId}</span>}
              {targetError && <div className="follow-up-target-error" role="alert"><span>{targetError}</span><button type="button" onClick={values.targetType === "client" ? onRetryClients : onRetryDeals}>Retry</button></div>}
              {!isEditing && !targetError && !targetLoading && targetOptions.length === 0 && (
                <span className="field-hint">{values.targetType === "client" ? <>No clients yet. <AppLink href="/clients">Add a client</AppLink>.</> : <>No deals yet. <AppLink href="/deals">Add a deal</AppLink>.</>}</span>
              )}
              {!isEditing && targetLoading && <span className="field-hint">Loading {values.targetType === "client" ? "clients" : "deals"}…</span>}
            </div>
          </>
        )}
        <div className="field">
          <label htmlFor="follow-up-status">Status</label>
          <select id="follow-up-status" name="status" value={values.status} onChange={update} aria-invalid={Boolean(errors.status)}>
            <option value="pending">Pending</option>
            <option value="completed">Completed</option>
          </select>
          {errors.status && <span className="field-message">{errors.status}</span>}
        </div>
        <div className="field follow-up-notes-field">
          <label htmlFor="follow-up-notes">Description / notes</label>
          <textarea id="follow-up-notes" name="notes" value={values.notes} onChange={update} maxLength={5000} placeholder="Add context or next steps" aria-invalid={Boolean(errors.notes)} />
          {errors.notes && <span className="field-message">{errors.notes}</span>}
        </div>
        {canAssignEmployees && <div className={`field follow-up-assignment-field ${errors.assignedEmployees ? "field-invalid" : ""}`}>
          <label htmlFor="follow-up-assignees">Assigned employees {isManager ? <span>(required)</span> : <span>(optional)</span>}</label>
          <select id="follow-up-assignees" multiple value={values.assignedEmployees.filter((id) => employees.some((employee) => employee.id === id))} onChange={updateAssignments} aria-invalid={Boolean(errors.assignedEmployees)} aria-describedby={errors.assignedEmployees ? "follow-up-assignees-error" : "follow-up-assignees-hint"}>
            {employees.map((employee) => <option value={employee.id} key={employee.id}>{employee.name} · {employee.role}</option>)}
          </select>
          {errors.assignedEmployees ? <span className="field-message" id="follow-up-assignees-error">{errors.assignedEmployees}</span> : <span className="field-hint" id="follow-up-assignees-hint">{employees.length ? "Use Ctrl or Command to select more than one." : "No eligible employees are available yet."}</span>}
        </div>}
      </div>
      <div className="record-form-actions">
        <button className="secondary-button" type="button" onClick={onCancel} disabled={isSubmitting}>Cancel</button>
        <button className="primary-button" type="submit" disabled={isSubmitting || Boolean(targetError) || (!isEditing && (targetLoading || targetOptions.length === 0))}>
          {isSubmitting ? <><span className="spinner" /> Saving…</> : isEditing ? "Save changes" : "Create follow-up"}
        </button>
      </div>
    </form>
  );
}
