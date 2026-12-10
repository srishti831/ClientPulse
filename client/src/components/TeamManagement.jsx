import { useEffect, useState } from "react";
import { apiRequest, getFriendlyError } from "../lib/api.js";

function TeamMessage({ notice, onDismiss }) {
  if (!notice.message) return null;
  return <div className={`team-notice team-notice-${notice.tone}`} role={notice.tone === "error" ? "alert" : "status"}><span aria-hidden="true">{notice.tone === "error" ? "!" : "✓"}</span><p>{notice.message}</p><button type="button" onClick={onDismiss} aria-label="Dismiss message">×</button></div>;
}

function EmployeeList({ members, emptyMessage, onRemove, team, busy, allowRemoval = false }) {
  if (!members.length) return <p className="managed-team-empty">{emptyMessage}</p>;
  return (
    <ul className="managed-team-member-list">
      {members.map((member) => (
        <li key={member.id}>
          <span className="managed-team-avatar" aria-hidden="true">{member.name?.trim()?.charAt(0)?.toUpperCase() || "U"}</span>
          <span className="managed-team-member-copy"><strong>{member.name}</strong><small>{member.email}</small></span>
          <span className={`team-role-badge team-role-${member.role}`}>{member.role === "manager" ? "Manager" : "Sales"}</span>
          {allowRemoval && !member.isManager && <button className="team-member-remove" type="button" onClick={() => onRemove(team, member)} disabled={busy} aria-label={`Remove ${member.name} from ${team.name}`}>Remove</button>}
        </li>
      ))}
    </ul>
  );
}

function TeamCard({ team, employees, isMainAdmin, draft, memberDraft, busy, onDraftChange, onSave, onDelete, onMemberDraft, onAddMember, onRemoveMember }) {
  const managerIds = new Set(team.managers.map((manager) => manager.id));
  const otherMembers = team.members.filter((member) => !managerIds.has(member.id));
  const currentMemberIds = new Set(team.members.map((member) => member.id));
  const candidates = employees.filter((employee) => !currentMemberIds.has(employee.id));

  return (
    <article className="managed-team-card">
      <div className="managed-team-card-heading">
        <div><span className="panel-eyebrow">TEAM</span><h3>{team.name}</h3><span>{team.members.length} {team.members.length === 1 ? "member" : "members"}</span></div>
        {isMainAdmin && <button className="managed-team-delete" type="button" onClick={() => onDelete(team)} disabled={busy}>Delete team</button>}
      </div>

      {isMainAdmin && <div className="managed-team-settings">
        <label><span>Team name</span><input value={draft.name} maxLength={120} onChange={(event) => onDraftChange(team.id, { ...draft, name: event.target.value })} /></label>
        <label><span>Team managers</span><select multiple value={draft.managerIds} onChange={(event) => onDraftChange(team.id, { ...draft, managerIds: Array.from(event.target.selectedOptions, (option) => option.value) })} aria-label={`Managers for ${team.name}`}>{employees.filter((employee) => employee.role === "manager").map((manager) => <option key={manager.id} value={manager.id}>{manager.name} · {manager.email}</option>)}</select><small>Use Ctrl or Command to select multiple managers.</small></label>
        <button className="secondary-button managed-team-save" type="button" onClick={() => onSave(team)} disabled={busy || !draft.name.trim()}>{busy ? "Saving…" : "Save team"}</button>
      </div>}

      <div className="managed-team-members-heading"><strong>Team managers</strong></div>
      <EmployeeList members={team.managers} emptyMessage="No manager assigned." team={team} busy={busy} />
      <div className="managed-team-members-heading"><strong>Team members</strong></div>
      <EmployeeList members={otherMembers} emptyMessage="No other team members." team={team} busy={busy} onRemove={onRemoveMember} allowRemoval={isMainAdmin} />

      {isMainAdmin && <div className="managed-team-add-member">
        <label><span>Add employee</span><select value={memberDraft || ""} onChange={(event) => onMemberDraft(team.id, event.target.value)}><option value="">Choose employee</option>{candidates.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} · {employee.role}</option>)}</select></label>
        <button type="button" className="primary-button" onClick={() => onAddMember(team)} disabled={busy || !memberDraft}>{busy ? "Saving…" : "Add to team"}</button>
      </div>}
    </article>
  );
}

export default function TeamManagement({ token }) {
  const [isMainAdmin, setIsMainAdmin] = useState(false);
  const [teams, setTeams] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [notice, setNotice] = useState({ message: "", tone: "success" });
  const [teamName, setTeamName] = useState("");
  const [newManagers, setNewManagers] = useState([]);
  const [teamDrafts, setTeamDrafts] = useState({});
  const [memberDrafts, setMemberDrafts] = useState({});
  const [busyKey, setBusyKey] = useState("");

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    const controller = new AbortController();
    setIsLoading(true);
    setIsMainAdmin(false);
    setError("");

    async function loadTeams() {
      const result = await apiRequest("/api/teams", { token, signal: controller.signal });
      const mainAdmin = result?.isMainAdmin === true;
      const employeeResult = mainAdmin ? await apiRequest("/api/teams/workspace-employees", { token, signal: controller.signal }) : null;
      if (!active) return;
      const nextTeams = Array.isArray(result?.teams) ? result.teams : [];
      setIsMainAdmin(mainAdmin);
      setTeams(nextTeams);
      setTeamDrafts(Object.fromEntries(nextTeams.map((team) => [team.id, { name: team.name, managerIds: team.managers.map((manager) => manager.id) }])));
      setEmployees(Array.isArray(employeeResult?.employees) ? employeeResult.employees : []);
    }

    loadTeams()
      .catch((requestError) => { if (active) setError(getFriendlyError(requestError)); })
      .finally(() => { if (active) setIsLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [token, retry]);

  function showNotice(message, tone = "success") {
    setNotice({ message, tone });
  }

  function replaceTeam(team) {
    setTeams((current) => current.some((item) => item.id === team.id) ? current.map((item) => item.id === team.id ? team : item) : [...current, team].sort((a, b) => a.name.localeCompare(b.name)));
    setTeamDrafts((current) => ({ ...current, [team.id]: { name: team.name, managerIds: team.managers.map((manager) => manager.id) } }));
  }

  async function createTeam(event) {
    event.preventDefault();
    if (!isMainAdmin || !teamName.trim()) return;
    setBusyKey("create");
    showNotice("");
    try {
      const result = await apiRequest("/api/teams", { method: "POST", token, body: JSON.stringify({ name: teamName.trim(), managerIds: newManagers }) });
      replaceTeam(result.team);
      setTeamName("");
      setNewManagers([]);
      showNotice(`${result.team.name} team created.`);
    } catch (requestError) { showNotice(getFriendlyError(requestError), "error"); }
    finally { setBusyKey(""); }
  }

  async function saveTeam(team) {
    if (!isMainAdmin) return;
    const draft = teamDrafts[team.id];
    if (!draft || !draft.name.trim()) return;
    setBusyKey(team.id);
    showNotice("");
    try {
      const result = await apiRequest(`/api/teams/${encodeURIComponent(team.id)}`, { method: "PATCH", token, body: JSON.stringify({ name: draft.name.trim(), managerIds: draft.managerIds }) });
      replaceTeam(result.team);
      showNotice(`${result.team.name} team updated.`);
    } catch (requestError) { showNotice(getFriendlyError(requestError), "error"); }
    finally { setBusyKey(""); }
  }

  async function deleteTeam(team) {
    if (!isMainAdmin || !window.confirm(`Delete the ${team.name} team? Employee accounts and client assignments will remain.`)) return;
    setBusyKey(team.id);
    showNotice("");
    try {
      await apiRequest(`/api/teams/${encodeURIComponent(team.id)}`, { method: "DELETE", token });
      setTeams((current) => current.filter((item) => item.id !== team.id));
      setTeamDrafts((current) => { const next = { ...current }; delete next[team.id]; return next; });
      showNotice(`${team.name} team deleted.`);
    } catch (requestError) { showNotice(getFriendlyError(requestError), "error"); }
    finally { setBusyKey(""); }
  }

  async function addMember(team) {
    if (!isMainAdmin) return;
    const employeeId = memberDrafts[team.id];
    if (!employeeId) return;
    setBusyKey(team.id);
    showNotice("");
    try {
      const result = await apiRequest(`/api/teams/${encodeURIComponent(team.id)}/members/${encodeURIComponent(employeeId)}`, { method: "POST", token });
      replaceTeam(result.team);
      setMemberDrafts((current) => ({ ...current, [team.id]: "" }));
      showNotice("Employee added to the team.");
    } catch (requestError) { showNotice(getFriendlyError(requestError), "error"); }
    finally { setBusyKey(""); }
  }

  async function removeMember(team, member) {
    if (!isMainAdmin || !window.confirm(`Remove ${member.name} from ${team.name}? Their workspace account and client assignments will remain.`)) return;
    setBusyKey(team.id);
    showNotice("");
    try {
      const result = await apiRequest(`/api/teams/${encodeURIComponent(team.id)}/members/${encodeURIComponent(member.id)}`, { method: "DELETE", token });
      replaceTeam(result.team);
      showNotice(`${member.name} removed from ${team.name}.`);
    } catch (requestError) { showNotice(getFriendlyError(requestError), "error"); }
    finally { setBusyKey(""); }
  }

  return (
    <section className="team-management-section" aria-labelledby="teams-heading">
      <TeamMessage notice={notice} onDismiss={() => showNotice("")} />
      <div className="team-section-heading"><div><span className="panel-eyebrow">COMPANY ORGANIZATION</span><h2 id="teams-heading">Teams</h2></div><span>{teams.length} {teams.length === 1 ? "team" : "teams"}</span></div>
      {isMainAdmin && <form className="team-create-form" onSubmit={createTeam}>
        <label><span>Team name</span><input value={teamName} onChange={(event) => setTeamName(event.target.value)} maxLength={120} placeholder="e.g. Client Success" required /></label>
        <label><span>Team managers</span><select multiple value={newManagers} onChange={(event) => setNewManagers(Array.from(event.target.selectedOptions, (option) => option.value))} aria-label="Assign team managers">{employees.filter((employee) => employee.role === "manager").map((manager) => <option key={manager.id} value={manager.id}>{manager.name} · {manager.email}</option>)}</select><small>Optional. Use Ctrl or Command to select multiple managers.</small></label>
        <button className="primary-button" type="submit" disabled={busyKey === "create" || !teamName.trim()}>{busyKey === "create" ? "Creating…" : "Create team"}</button>
      </form>}
      {error ? <div className="team-error-state" role="alert"><p>{error}</p><button className="secondary-button" type="button" onClick={() => setRetry((value) => value + 1)}>Try again</button></div> : isLoading ? <div className="team-skeleton-list" role="status" aria-label="Loading teams"><span /><span /></div> : teams.length === 0 ? <div className="managed-teams-empty"><strong>{isMainAdmin ? "No teams yet" : "You aren’t a member of a team yet"}</strong><p>{isMainAdmin ? "Create teams to organize employees and assign client work." : "Your workspace admin can assign you to a team."}</p></div> : <div className="managed-team-grid">{teams.map((team) => <TeamCard key={team.id} team={team} employees={employees} isMainAdmin={isMainAdmin} draft={teamDrafts[team.id] || { name: team.name, managerIds: team.managers.map((manager) => manager.id) }} memberDraft={memberDrafts[team.id]} busy={busyKey === team.id} onDraftChange={(id, value) => setTeamDrafts((current) => ({ ...current, [id]: value }))} onSave={saveTeam} onDelete={deleteTeam} onMemberDraft={(id, value) => setMemberDrafts((current) => ({ ...current, [id]: value }))} onAddMember={addMember} onRemoveMember={removeMember} />)}</div>}
    </section>
  );
}
