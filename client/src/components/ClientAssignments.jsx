import { useEffect, useMemo, useState } from "react";
import { apiRequest, getFriendlyError } from "../lib/api.js";

function employeeId(employee) {
  return typeof employee === "string" ? employee : employee?._id || employee?.id;
}

export default function ClientAssignments({ client, token, user, onUpdated }) {
  const [employees, setEmployees] = useState([]);
  const [selectedEmployee, setSelectedEmployee] = useState("");
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const assignedIds = useMemo(() => new Set((client.assignedEmployees || []).map(employeeId).filter(Boolean)), [client.assignedEmployees]);
  const availableEmployees = employees.filter((employee) => !assignedIds.has(employee.id));

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    apiRequest("/api/teams/assignable-employees", { token, signal: controller.signal })
      .then((result) => { if (active) setEmployees(Array.isArray(result?.employees) ? result.employees : []); })
      .catch((requestError) => { if (active) setError(getFriendlyError(requestError)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [token, retry]);

  async function changeAssignment(employee, action) {
    const id = employeeId(employee);
    if (!id) return;
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest(`/api/clients/${encodeURIComponent(client._id)}/assignees`, {
        method: "PATCH",
        token,
        body: JSON.stringify({ [action]: [id] }),
      });
      if (!result?.client) throw new Error("The client assignment response was incomplete.");
      onUpdated(result.client);
      setNotice(action === "add" ? "Employee added to this client." : "Employee removed from this client.");
      if (action === "add") setSelectedEmployee("");
    } catch (requestError) {
      setError(getFriendlyError(requestError));
    } finally {
      setBusyId("");
    }
  }

  return (
    <section className="client-assignments-panel" aria-labelledby="client-assignments-title">
      <div className="client-section-heading"><div><span className="panel-eyebrow">SHARED CLIENT</span><h2 id="client-assignments-title">Assigned employees</h2></div><span>{assignedIds.size}</span></div>
      <p className="client-assignments-description">Client details are shared company-wide. Assign employees to show who is working with this client.</p>
      {error && <div className="record-inline-error" role="alert"><span>{error}</span><button type="button" onClick={() => setRetry((value) => value + 1)}>Retry</button></div>}
      {notice && <p className="client-assignment-notice" role="status">{notice}</p>}
      {loading ? <p className="client-assignment-loading" role="status">Loading workspace employees…</p> : (
        <>
          {(client.assignedEmployees || []).length ? <ul className="client-assignee-list">{client.assignedEmployees.map((employee) => {
            const id = employeeId(employee);
            const name = typeof employee === "object" ? employee.name || employee.email : "Employee";
            const role = typeof employee === "object" ? employee.role : "";
            const canRemove = user?.role === "admin" || employees.some((option) => option.id === id);
            return <li key={id || name}><span className="client-assignee-avatar" aria-hidden="true">{String(name).charAt(0).toUpperCase()}</span><span><strong>{name}</strong><small>{role}</small></span>{canRemove ? <button className="client-assignee-remove" type="button" onClick={() => changeAssignment(employee, "remove")} disabled={!id || busyId === id} aria-label={`Remove ${name} from this client`}>{busyId === id ? "Saving…" : "Remove"}</button> : <small className="client-assignee-scope">Other team</small>}</li>;
          })}</ul> : <div className="client-assignment-empty">No employees are assigned to this client yet.</div>}
          <div className="client-assignment-add"><label htmlFor="client-employee-assignee">Add an employee</label><div><select id="client-employee-assignee" value={selectedEmployee} onChange={(event) => setSelectedEmployee(event.target.value)} disabled={availableEmployees.length === 0}><option value="">{availableEmployees.length ? "Choose an employee" : "No eligible employees to add"}</option>{availableEmployees.map((employee) => <option value={employee.id} key={employee.id}>{employee.name} · {employee.role}</option>)}</select><button className="secondary-button" type="button" onClick={() => changeAssignment(selectedEmployee, "add")} disabled={!selectedEmployee || Boolean(busyId)}>Add employee</button></div></div>
        </>
      )}
    </section>
  );
}
