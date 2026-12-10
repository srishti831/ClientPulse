import { useEffect, useMemo, useState } from "react";
import RecordDialog from "./RecordDialog.jsx";
import { apiRequest, getFriendlyError } from "../lib/api.js";

function formatActivityDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}

function EditableList({ title, items, field, maxLength, onChange, onAdd, onRemove }) {
  return (
    <section className="meeting-edit-section">
      <div className="meeting-edit-heading"><h3>{title}</h3><button type="button" className="meeting-text-action" onClick={() => onAdd(field)} disabled={items.length >= 8}>Add item</button></div>
      {items.length === 0 ? <p className="meeting-empty-line">No {title.toLowerCase()} suggested.</p> : items.map((item, index) => (
        <div className="meeting-edit-row" key={`${field}-${index}`}>
          <textarea value={item} onChange={(event) => onChange(field, index, event.target.value)} maxLength={maxLength} rows={2} aria-label={`${title} ${index + 1}`} />
          <button type="button" className="meeting-remove-action" onClick={() => onRemove(field, index)} aria-label={`Remove ${title.toLowerCase()} ${index + 1}`}>×</button>
        </div>
      ))}
    </section>
  );
}

export default function MeetingNotesAssistant({ client, token }) {
  const [notes, setNotes] = useState("");
  const [draft, setDraft] = useState(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isCreatingFollowUps, setIsCreatingFollowUps] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [savedSummary, setSavedSummary] = useState("");
  const [followUpError, setFollowUpError] = useState("");
  const [followUpResult, setFollowUpResult] = useState("");
  const [showFollowUpConfirmation, setShowFollowUpConfirmation] = useState(false);
  const [timeline, setTimeline] = useState([]);
  const [timelineLoading, setTimelineLoading] = useState(true);
  const [timelineError, setTimelineError] = useState("");
  const [timelineReload, setTimelineReload] = useState(0);

  useEffect(() => {
    if (!token || !client?._id) return undefined;
    let current = true;
    const controller = new AbortController();
    const params = new URLSearchParams({ recordType: "client", recordId: client._id, page: "1", limit: "10" });
    setTimelineLoading(true);
    setTimelineError("");
    apiRequest(`/api/activities?${params.toString()}`, { token, signal: controller.signal })
      .then((result) => { if (current) setTimeline(Array.isArray(result?.activities) ? result.activities : []); })
      .catch((requestError) => { if (current) setTimelineError(getFriendlyError(requestError)); })
      .finally(() => { if (current) setTimelineLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [token, client?._id, timelineReload]);

  const selectedFollowUps = useMemo(
    () => draft?.suggestedFollowUps.filter((item) => item.selected) ?? [],
    [draft],
  );
  const selectedFollowUpsMissingDates = selectedFollowUps.some((item) => !item.dueDate);
  const selectedFollowUpsMissingTitles = selectedFollowUps.some((item) => !item.title.trim());

  async function generateSummary(event) {
    event.preventDefault();
    if (!notes.trim() || isGenerating) return;
    setIsGenerating(true);
    setError("");
    setNotice("");
    setSavedSummary("");
    setFollowUpError("");
    setFollowUpResult("");
    setDraft(null);
    try {
      const result = await apiRequest(`/api/clients/${encodeURIComponent(client._id)}/meeting-notes/generate`, {
        method: "POST",
        token,
        body: JSON.stringify({ notes: notes.trim() }),
      });
      const meetingNotes = result?.meetingNotes;
      if (!meetingNotes || typeof meetingNotes.summary !== "string" || !Array.isArray(meetingNotes.keyPoints) || !Array.isArray(meetingNotes.actionItems) || !Array.isArray(meetingNotes.suggestedFollowUps)) {
        throw new Error("The AI response was incomplete. Please try generating the summary again.");
      }
      setDraft({
        summary: meetingNotes.summary,
        keyPoints: meetingNotes.keyPoints,
        actionItems: meetingNotes.actionItems,
        suggestedFollowUps: meetingNotes.suggestedFollowUps.map((item) => ({ ...item, dueDate: "", selected: false })),
      });
    } catch (requestError) {
      setError(getFriendlyError(requestError));
    } finally {
      setIsGenerating(false);
    }
  }

  function updateList(field, index, value) {
    setDraft((current) => ({ ...current, [field]: current[field].map((item, itemIndex) => itemIndex === index ? value : item) }));
  }

  function addListItem(field) {
    setDraft((current) => ({ ...current, [field]: [...current[field], ""] }));
  }

  function removeListItem(field, index) {
    setDraft((current) => ({ ...current, [field]: current[field].filter((_item, itemIndex) => itemIndex !== index) }));
  }

  function updateSuggestedFollowUp(index, field, value) {
    setDraft((current) => ({
      ...current,
      suggestedFollowUps: current.suggestedFollowUps.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: value } : item),
    }));
  }

  async function saveSummary() {
    if (!draft?.summary.trim() || isSaving) return;
    setIsSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest(`/api/clients/${encodeURIComponent(client._id)}/meeting-notes/save-summary`, {
        method: "POST",
        token,
        body: JSON.stringify({ summary: draft.summary.trim() }),
      });
      setSavedSummary(draft.summary.trim());
      setNotice("Meeting summary saved to this client's activity timeline.");
      setTimelineReload((value) => value + 1);
    } catch (requestError) {
      setError(getFriendlyError(requestError));
    } finally {
      setIsSaving(false);
    }
  }

  async function createSelectedFollowUps() {
    if (!selectedFollowUps.length || selectedFollowUpsMissingDates || selectedFollowUpsMissingTitles || isCreatingFollowUps) return;
    setIsCreatingFollowUps(true);
    setShowFollowUpConfirmation(false);
    setFollowUpError("");
    setFollowUpResult("");
    const createdIndexes = new Set();
    const failures = [];
    for (const suggestion of selectedFollowUps) {
      const index = draft.suggestedFollowUps.indexOf(suggestion);
      try {
        await apiRequest("/api/follow-ups", {
          method: "POST",
          token,
          body: JSON.stringify({
            title: suggestion.title.trim(),
            notes: suggestion.notes.trim(),
            dueDate: suggestion.dueDate,
            client: client._id,
          }),
        });
        createdIndexes.add(index);
      } catch (requestError) {
        failures.push(`${suggestion.title}: ${getFriendlyError(requestError)}`);
      }
    }
    if (createdIndexes.size) {
      setDraft((current) => ({
        ...current,
        suggestedFollowUps: current.suggestedFollowUps.map((item, index) => createdIndexes.has(index) ? { ...item, selected: false } : item),
      }));
      setFollowUpResult(`${createdIndexes.size} follow-up${createdIndexes.size === 1 ? " was" : "s were"} created for ${client.companyName}.`);
    }
    if (failures.length) setFollowUpError(failures.join(" "));
    if (!createdIndexes.size && !failures.length) setFollowUpError("No follow-ups were selected.");
    setIsCreatingFollowUps(false);
  }

  return (
    <>
      <section className="meeting-assistant-panel" aria-labelledby="meeting-assistant-title">
        <div className="meeting-assistant-heading">
          <div><span className="panel-eyebrow">AI MEETING ASSISTANT</span><h2 id="meeting-assistant-title">Meeting notes</h2><p>Turn client conversations into a clear summary and next steps.</p></div>
          <span className="meeting-ai-mark" aria-hidden="true">AI</span>
        </div>

        <form onSubmit={generateSummary} className="meeting-notes-form">
          <label htmlFor="meeting-notes-input">Paste meeting notes</label>
          <textarea id="meeting-notes-input" value={notes} onChange={(event) => setNotes(event.target.value)} rows={7} maxLength={30000} placeholder="Paste notes from your client meeting…" />
          <div className="meeting-notes-form-footer"><span>{notes.length.toLocaleString()} / 30,000 characters · Notes are sent to Gemini for generation and are not saved by ClientPulse.</span><button className="primary-button" type="submit" disabled={!notes.trim() || isGenerating}>{isGenerating ? <><span className="spinner" /> Summarizing…</> : <>Generate summary <span aria-hidden="true">→</span></>}</button></div>
        </form>

        {error && <div className="meeting-inline-alert" role="alert">{error}</div>}
        {notice && <div className="meeting-inline-success" role="status">{notice}</div>}

        {draft && <div className="meeting-result-editor">
          <div className="meeting-result-heading"><div><strong>Review and edit</strong><span>Nothing is saved until you choose an action.</span></div><span className="meeting-result-status">AI DRAFT</span></div>
          <label className="meeting-summary-label" htmlFor="meeting-summary">Meeting summary</label>
          <textarea className="meeting-summary-field" id="meeting-summary" value={draft.summary} onChange={(event) => { setDraft((current) => ({ ...current, summary: event.target.value })); setSavedSummary(""); }} maxLength={1200} rows={4} />
          <div className="meeting-character-count">{draft.summary.length} / 1,200</div>
          <EditableList title="Key points" field="keyPoints" items={draft.keyPoints} maxLength={500} onChange={updateList} onAdd={addListItem} onRemove={removeListItem} />
          <EditableList title="Action items" field="actionItems" items={draft.actionItems} maxLength={500} onChange={updateList} onAdd={addListItem} onRemove={removeListItem} />

          <section className="meeting-edit-section">
            <div className="meeting-edit-heading"><div><h3>Suggested follow-ups</h3><p>Choose suggestions, edit the details, and set due dates. They are created only after confirmation.</p></div></div>
            {draft.suggestedFollowUps.length === 0 ? <p className="meeting-empty-line">No follow-ups were suggested from these notes.</p> : <div className="meeting-suggestion-list">{draft.suggestedFollowUps.map((item, index) => (
              <article className={`meeting-suggestion-card${item.selected ? " meeting-suggestion-selected" : ""}`} key={`suggestion-${index}`}>
                <label className="meeting-suggestion-select"><input type="checkbox" checked={item.selected} onChange={(event) => updateSuggestedFollowUp(index, "selected", event.target.checked)} /><span>Include</span></label>
                <label className="meeting-suggestion-field">Title<input value={item.title} onChange={(event) => updateSuggestedFollowUp(index, "title", event.target.value)} maxLength={200} /></label>
                <label className="meeting-suggestion-field">Notes<textarea value={item.notes} onChange={(event) => updateSuggestedFollowUp(index, "notes", event.target.value)} maxLength={1000} rows={2} /></label>
                <label className="meeting-suggestion-field meeting-suggestion-date">Due date<input type="date" value={item.dueDate} onChange={(event) => updateSuggestedFollowUp(index, "dueDate", event.target.value)} /></label>
              </article>
            ))}</div>}
            {selectedFollowUps.length > 0 && selectedFollowUpsMissingDates && <p className="meeting-date-hint" role="status">Choose a due date for each selected follow-up.</p>}
            {selectedFollowUps.length > 0 && selectedFollowUpsMissingTitles && <p className="meeting-date-hint" role="status">Each selected follow-up needs a title.</p>}
          </section>

          <div className="meeting-result-actions"><button className="secondary-button" type="button" onClick={() => void saveSummary()} disabled={!draft.summary.trim() || isSaving || savedSummary === draft.summary.trim()}>{isSaving ? <><span className="spinner spinner-dark" /> Saving…</> : savedSummary === draft.summary.trim() ? "Saved to timeline" : "Save summary to timeline"}</button><button className="primary-button" type="button" onClick={() => { setFollowUpError(""); setFollowUpResult(""); setShowFollowUpConfirmation(true); }} disabled={!selectedFollowUps.length || selectedFollowUpsMissingDates || selectedFollowUpsMissingTitles || isCreatingFollowUps}>{isCreatingFollowUps ? <><span className="spinner" /> Creating…</> : <>Create {selectedFollowUps.length || "selected"} follow-ups</>}</button></div>
          {followUpResult && <div className="meeting-inline-success" role="status">{followUpResult}</div>}
          {followUpError && <div className="meeting-inline-alert" role="alert">{followUpError}</div>}
        </div>}
      </section>

      <section className="client-meeting-timeline" aria-labelledby="client-meeting-timeline-title">
        <div className="meeting-timeline-heading"><div><span className="panel-eyebrow">CLIENT HISTORY</span><h2 id="client-meeting-timeline-title">Activity timeline</h2></div><span>{timelineLoading ? "Loading" : `${timeline.length} recent`}</span></div>
        {timelineError ? <div className="meeting-timeline-error" role="alert"><span>{timelineError}</span><button type="button" onClick={() => setTimelineReload((value) => value + 1)}>Retry</button></div> : timelineLoading ? <div className="meeting-timeline-loading" role="status">Loading client activity…</div> : timeline.length === 0 ? <p className="meeting-timeline-empty">Client activity will appear here as your workspace records change.</p> : (
          <ol className="meeting-timeline-list">{timeline.map((activity) => (
            <li key={activity._id} className="meeting-timeline-item"><span className={`meeting-timeline-mark${activity.actionType === "noteAdded" ? " meeting-timeline-mark-note" : ""}`} aria-hidden="true">{activity.actionType === "noteAdded" ? "N" : activity.actionType === "created" ? "+" : activity.actionType === "deleted" ? "−" : "↻"}</span><div><div className="meeting-timeline-meta"><strong>{activity.performedBy?.name || "Workspace member"}</strong><time dateTime={activity.occurredAt}>{formatActivityDate(activity.occurredAt)}</time></div><p>{activity.description}</p>{activity.details && <blockquote>{activity.details}</blockquote>}</div></li>
          ))}</ol>
        )}
      </section>

      {showFollowUpConfirmation && <RecordDialog title="Create selected follow-ups?" description="Review the items and due dates. ClientPulse will create only these follow-ups for this client." onClose={() => { if (!isCreatingFollowUps) setShowFollowUpConfirmation(false); }}><div className="meeting-confirmation-content"><ul>{selectedFollowUps.map((item) => <li key={item.title}><strong>{item.title}</strong><span>Due {item.dueDate}</span></li>)}</ul><div className="record-form-actions"><button className="secondary-button" type="button" onClick={() => setShowFollowUpConfirmation(false)}>Go back</button><button className="primary-button" type="button" onClick={() => void createSelectedFollowUps()} disabled={isCreatingFollowUps}>{isCreatingFollowUps ? "Creating…" : `Confirm ${selectedFollowUps.length} follow-ups`}</button></div></div></RecordDialog>}
    </>
  );
}
