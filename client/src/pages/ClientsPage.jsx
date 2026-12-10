import { useEffect, useMemo, useState } from "react";
import AppLink from "../components/AppLink.jsx";
import ClientForm from "../components/ClientForm.jsx";
import ContactForm from "../components/ContactForm.jsx";
import ClientCsvTools from "../components/ClientCsvTools.jsx";
import ClientAssignments from "../components/ClientAssignments.jsx";
import MeetingNotesAssistant from "../components/MeetingNotesAssistant.jsx";
import FollowUpMessageGenerator from "../components/FollowUpMessageGenerator.jsx";
import RecordDialog from "../components/RecordDialog.jsx";
import WorkspaceLayout from "../components/WorkspaceLayout.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { apiRequest, getFriendlyError } from "../lib/api.js";
import { navigate, usePathname } from "../lib/navigation.js";

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function safeWebsiteUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function HealthBadge({ health }) {
  if (!health) return <span className="health-badge health-unknown">Health score unavailable</span>;
  const statusClass = String(health.status || "unknown").toLowerCase().replace(/\s+/g, "-");
  return (
    <span className={`health-badge health-${statusClass}`}>
      <span className="health-score">{Number.isFinite(Number(health.score)) ? health.score : "—"}</span>
      <span>{health.status || "Unknown"}</span>
    </span>
  );
}

function Notice({ message, onDismiss }) {
  if (!message) return null;
  return (
    <div className="client-success" role="status">
      <span aria-hidden="true">✓</span><p>{message}</p>
      <button type="button" onClick={onDismiss} aria-label="Dismiss message">×</button>
    </div>
  );
}

function LoadingCards() {
  return (
    <div className="client-list-skeleton" role="status" aria-label="Loading clients">
      {[1, 2, 3].map((item) => <span className="client-card-skeleton" key={item} />)}
    </div>
  );
}

function EmptyClients({ hasSearch, onAdd }) {
  return (
    <div className="clients-empty-state">
      <span className="clients-empty-icon" aria-hidden="true">CL</span>
      <h2>{hasSearch ? "No clients match that search" : "Your client list is ready"}</h2>
      <p>{hasSearch ? "Try another company name, email, or phone number." : "Add your first client to keep their details and relationship health in one place."}</p>
      {!hasSearch && <button className="primary-button" type="button" onClick={onAdd}>Add your first client <span aria-hidden="true">+</span></button>}
    </div>
  );
}

function ClientCard({ client }) {
  return (
    <article className="client-card">
      <div className="client-card-main">
        <span className="client-company-avatar" aria-hidden="true">{client.companyName?.trim()?.charAt(0)?.toUpperCase() || "C"}</span>
        <div className="client-card-heading">
          <h2><AppLink href={`/clients/${client._id}`}>{client.companyName}</AppLink></h2>
          <p>{[client.email, client.phoneNumber].filter(Boolean).join(" · ") || "No email or phone added"}</p>
        </div>
        <HealthBadge health={client.healthScore} />
      </div>
      <div className="client-card-footer">
        <div className="client-card-details">
          {client.website && <span>{client.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}</span>}
          {client.address && <span>{client.address}</span>}
          {client.contractRenewalDate && <span>Renewal {formatDate(client.contractRenewalDate)}</span>}
        </div>
        <AppLink className="client-open-link" href={`/clients/${client._id}`}>View client <span aria-hidden="true">→</span></AppLink>
      </div>
    </article>
  );
}

function ContactCard({ contact, canDelete, onEdit, onDelete, deleting }) {
  return (
    <article className="contact-card">
      <span className="contact-avatar" aria-hidden="true">{contact.name?.trim()?.charAt(0)?.toUpperCase() || "C"}</span>
      <div className="contact-card-copy">
        <strong>{contact.name}</strong>
        {contact.jobTitle && <span>{contact.jobTitle}</span>}
        <div className="contact-card-meta">
          {contact.email && <span>{contact.email}</span>}
          {contact.phoneNumber && <span>{contact.phoneNumber}</span>}
          {!contact.email && !contact.phoneNumber && <span>No contact details added</span>}
        </div>
      </div>
      <div className="contact-actions">
        <button className="subtle-action" type="button" onClick={onEdit}>Edit</button>
        {canDelete && <button className="subtle-action destructive-action" type="button" onClick={onDelete} disabled={deleting}>{deleting ? "Deleting…" : "Delete"}</button>}
      </div>
    </article>
  );
}

function ClientDetail({ client, token, user, contacts, contactsLoading, contactsError, clientError, canDelete, isDeletingClient, onEditClient, onDeleteClient, onAddContact, onEditContact, onDeleteContact, onRetryClient, onRetryContacts, onClientUpdated, deletingContact }) {
  const health = client.healthScore;
  const websiteUrl = safeWebsiteUrl(client.website);
  return (
    <>
      <div className="client-detail-back"><AppLink href="/clients"><span aria-hidden="true">←</span> All clients</AppLink></div>
      <section className="client-detail-heading">
        <div className="client-detail-identity">
          <span className="client-company-avatar client-company-avatar-large" aria-hidden="true">{client.companyName?.trim()?.charAt(0)?.toUpperCase() || "C"}</span>
          <div>
            <span className="page-overline">CLIENT PROFILE</span>
            <h1>{client.companyName}</h1>
            <div className="client-heading-meta">{client.email || "No email"}{client.phoneNumber ? ` · ${client.phoneNumber}` : ""}</div>
          </div>
        </div>
        <div className="client-detail-actions">
          <button className="secondary-button" type="button" onClick={onEditClient}>Edit client</button>
          {canDelete && <button className="secondary-button danger-outline" type="button" onClick={onDeleteClient} disabled={isDeletingClient}>{isDeletingClient ? "Deleting…" : "Delete client"}</button>}
        </div>
      </section>

      <div className="client-detail-grid">
        <section className="client-info-panel">
          {clientError && <div className="record-inline-error" role="alert"><span>{clientError}</span><button type="button" onClick={onRetryClient}>Refresh</button></div>}
          <div className="client-section-heading"><div><span className="panel-eyebrow">COMPANY PROFILE</span><h2>Client details</h2></div></div>
          <dl className="client-info-list">
            <div><dt>Email</dt><dd>{client.email || "—"}</dd></div>
            <div><dt>Phone</dt><dd>{client.phoneNumber || "—"}</dd></div>
            <div><dt>Website</dt><dd>{client.website ? (websiteUrl ? <a href={websiteUrl} target="_blank" rel="noreferrer">{client.website}</a> : client.website) : "—"}</dd></div>
            <div><dt>Address</dt><dd>{client.address || "—"}</dd></div>
            <div><dt>Contract renewal</dt><dd>{formatDate(client.contractRenewalDate) || "No date set"}</dd></div>
          </dl>
        </section>

        <section className={`health-panel health-panel-${String(health?.status || "unknown").toLowerCase().replace(/\s+/g, "-")}`}>
          <div className="client-section-heading"><div><span className="panel-eyebrow">RELATIONSHIP PULSE</span><h2>Client health</h2></div><HealthBadge health={health} /></div>
          <div className="health-score-display">
            <strong>{Number.isFinite(Number(health?.score)) ? health.score : "—"}</strong><span>/ 100</span>
          </div>
          <div className="health-meter" aria-label={health ? `Health score ${health.score} out of 100` : "Health score unavailable"}>
            <span style={{ width: `${Math.max(0, Math.min(100, Number(health?.score) || 0))}%` }} />
          </div>
          <p className="health-reason">{health?.reason || "A health explanation is not available yet."}</p>
          <div className="health-facts">
            <span>{health?.overdueFollowUps || 0} overdue follow-ups</span>
            {health?.daysUntilRenewal !== null && health?.daysUntilRenewal !== undefined && <span>{health.daysUntilRenewal < 0 ? "Renewal date passed" : `Renewal in ${health.daysUntilRenewal} days`}</span>}
          </div>
        </section>
      </div>

      <ClientAssignments client={client} token={token} user={user} onUpdated={onClientUpdated} />

      <section className="client-contacts-panel">
        <div className="client-section-heading contacts-heading">
          <div><span className="panel-eyebrow">PEOPLE</span><h2>Contacts <span className="contact-count">{contacts.length}</span></h2></div>
          <button className="primary-button small-primary-button" type="button" onClick={onAddContact}><span aria-hidden="true">+</span> Add contact</button>
        </div>
        {contactsError && <div className="record-inline-error" role="alert"><span>{contactsError}</span><button type="button" onClick={onRetryContacts}>Try again</button></div>}
        {contactsLoading ? (
          <div className="contact-list-skeleton" role="status" aria-label="Loading contacts"><span /><span /></div>
        ) : contactsError ? null : contacts.length === 0 ? (
          <div className="contacts-empty"><p>No contacts for this client yet.</p><span>Add a person to keep the right details close at hand.</span></div>
        ) : (
          <div className="contact-list">
            {contacts.map((contact) => (
              <ContactCard
                key={contact._id}
                contact={contact}
                canDelete={canDelete}
                deleting={deletingContact === contact._id}
                onEdit={() => onEditContact(contact)}
                onDelete={() => onDeleteContact(contact)}
              />
            ))}
          </div>
        )}
      </section>

      <MeetingNotesAssistant key={client._id} client={client} token={token} />
      <FollowUpMessageGenerator key={`client-${client._id}`} token={token} targetType="client" targetId={client._id} targetName={client.companyName} />
    </>
  );
}

export default function ClientsPage() {
  const { token, user, signOut } = useAuth();
  const pathname = usePathname();
  const clientId = pathname.startsWith("/clients/") ? pathname.slice("/clients/".length).split("/")[0] : null;
  const [clients, setClients] = useState([]);
  const [clientsLoading, setClientsLoading] = useState(false);
  const [clientsError, setClientsError] = useState("");
  const [client, setClient] = useState(null);
  const [loadedClientId, setLoadedClientId] = useState(null);
  const [clientLoading, setClientLoading] = useState(false);
  const [clientError, setClientError] = useState("");
  const [contacts, setContacts] = useState([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [contactsError, setContactsError] = useState("");
  const [isDeletingClient, setIsDeletingClient] = useState(false);
  const [query, setQuery] = useState("");
  const [dialogMode, setDialogMode] = useState(null);
  const [editingContact, setEditingContact] = useState(null);
  const [modalError, setModalError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingContact, setDeletingContact] = useState(null);
  const [successMessage, setSuccessMessage] = useState("");
  const [clientListReload, setClientListReload] = useState(0);
  const [detailReload, setDetailReload] = useState(0);
  const [contactsReload, setContactsReload] = useState(0);
  const canDelete = user?.role !== "sales";
  const canImportExport = ["admin", "manager"].includes(user?.role);
  const currentClient = loadedClientId === clientId ? client : null;

  useEffect(() => {
    if (!token || clientId) return undefined;
    let current = true;
    const controller = new AbortController();
    setClientsLoading(true);
    setClientsError("");
    apiRequest("/api/clients", { token, signal: controller.signal })
      .then((result) => {
        if (current) setClients(Array.isArray(result?.clients) ? result.clients : []);
      })
      .catch((error) => {
        if (current) setClientsError(getFriendlyError(error));
      })
      .finally(() => {
        if (current) setClientsLoading(false);
      });
    return () => { current = false; controller.abort(); };
  }, [token, clientId, clientListReload]);

  useEffect(() => {
    if (!token || !clientId) return undefined;
    let current = true;
    const controller = new AbortController();
    setClientLoading(true);
    setClientError("");
    apiRequest(`/api/clients/${encodeURIComponent(clientId)}`, { token, signal: controller.signal })
      .then((result) => {
        if (!result?.client) throw new Error("The client response was incomplete.");
        if (current) {
          setClient(result.client);
          setLoadedClientId(clientId);
        }
      })
      .catch((error) => {
        if (current) setClientError(getFriendlyError(error));
      })
      .finally(() => {
        if (current) setClientLoading(false);
      });
    return () => { current = false; controller.abort(); };
  }, [token, clientId, detailReload]);

  useEffect(() => {
    if (!token || !clientId) return undefined;
    let current = true;
    const controller = new AbortController();
    setContactsLoading(true);
    setContactsError("");
    apiRequest(`/api/clients/${encodeURIComponent(clientId)}/contacts`, { token, signal: controller.signal })
      .then((result) => {
        if (current) setContacts(Array.isArray(result?.contacts) ? result.contacts : []);
      })
      .catch((error) => {
        if (current) setContactsError(getFriendlyError(error));
      })
      .finally(() => {
        if (current) setContactsLoading(false);
      });
    return () => { current = false; controller.abort(); };
  }, [token, clientId, contactsReload]);

  const visibleClients = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return clients;
    return clients.filter((item) => [item.companyName, item.email, item.phoneNumber, item.website, item.address]
      .some((value) => String(value || "").toLowerCase().includes(normalizedQuery)));
  }, [clients, query]);

  function logout() {
    signOut();
    navigate("/login", { replace: true });
  }

  function openDialog(mode, contact = null) {
    setModalError("");
    setEditingContact(contact);
    setDialogMode(mode);
  }

  function closeDialog() {
    if (isSubmitting) return;
    setDialogMode(null);
    setEditingContact(null);
    setModalError("");
  }

  async function saveClient(values) {
    setIsSubmitting(true);
    setModalError("");
    try {
      if (dialogMode === "editClient" && currentClient) {
        const result = await apiRequest(`/api/clients/${encodeURIComponent(currentClient._id)}`, {
          method: "PATCH", token, body: JSON.stringify(values),
        });
        setClient(result.client);
        setLoadedClientId(clientId);
        setClients((current) => current.map((item) => item._id === result.client._id ? result.client : item));
        setSuccessMessage("Client details updated.");
      } else {
        const result = await apiRequest("/api/clients", { method: "POST", token, body: JSON.stringify(values) });
        setClients((current) => [result.client, ...current.filter((item) => item._id !== result.client._id)]);
        setQuery("");
        setSuccessMessage(`${result.client.companyName} was added to your clients.`);
      }
      setDialogMode(null);
      setModalError("");
    } catch (error) {
      setModalError(getFriendlyError(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function refreshClientHealth(changeMessage) {
    if (!currentClient) return;
    try {
      const result = await apiRequest(`/api/clients/${encodeURIComponent(currentClient._id)}`, { token });
      if (result?.client) {
        setClient(result.client);
        setLoadedClientId(clientId);
      }
      setClientError("");
    } catch (error) {
      setClientError(`${changeMessage}, but the health score could not be refreshed. ${getFriendlyError(error)}`);
    }
  }

  async function saveContact(values) {
    if (!currentClient) return;
    setIsSubmitting(true);
    setModalError("");
    const base = `/api/clients/${encodeURIComponent(currentClient._id)}/contacts`;
    try {
      if (dialogMode === "editContact" && editingContact) {
        const result = await apiRequest(`${base}/${encodeURIComponent(editingContact._id)}`, {
          method: "PATCH", token, body: JSON.stringify(values),
        });
        setContacts((current) => current.map((item) => item._id === result.contact._id ? result.contact : item));
        setSuccessMessage("Contact details updated.");
        await refreshClientHealth("Contact update succeeded");
      } else {
        const result = await apiRequest(base, { method: "POST", token, body: JSON.stringify(values) });
        setContacts((current) => [result.contact, ...current.filter((item) => item._id !== result.contact._id)]);
        setSuccessMessage(`${result.contact.name} was added as a contact.`);
        await refreshClientHealth("Contact creation succeeded");
      }
      setDialogMode(null);
      setEditingContact(null);
      setModalError("");
    } catch (error) {
      setModalError(getFriendlyError(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function deleteClient() {
    if (!currentClient) return;
    const confirmed = window.confirm(`Delete ${currentClient.companyName}? This will also permanently delete its contacts, contracts, deals, and follow-ups. This cannot be undone.`);
    if (!confirmed) return;
    setIsDeletingClient(true);
    setClientError("");
    try {
      await apiRequest(`/api/clients/${encodeURIComponent(currentClient._id)}`, { method: "DELETE", token });
      setClients((current) => current.filter((item) => item._id !== currentClient._id));
      setClient(null);
      setContacts([]);
      setSuccessMessage(`${currentClient.companyName} and its related records were deleted.`);
      navigate("/clients");
    } catch (error) {
      setClientError(getFriendlyError(error));
    } finally {
      setIsDeletingClient(false);
    }
  }

  async function deleteContact(contact) {
    if (!currentClient) return;
    if (!window.confirm(`Delete ${contact.name} from ${currentClient.companyName}? This cannot be undone.`)) return;
    setDeletingContact(contact._id);
    setContactsError("");
    try {
      await apiRequest(`/api/clients/${encodeURIComponent(currentClient._id)}/contacts/${encodeURIComponent(contact._id)}`, { method: "DELETE", token });
      setContacts((current) => current.filter((item) => item._id !== contact._id));
      setSuccessMessage(`${contact.name} was deleted.`);
      await refreshClientHealth("Contact deletion succeeded");
    } catch (error) {
      setContactsError(getFriendlyError(error));
    } finally {
      setDeletingContact(null);
    }
  }

  const isDetail = Boolean(clientId);
  const title = isDetail ? currentClient?.companyName || "Client details" : "Clients";

  return (
    <WorkspaceLayout user={user} pathname={pathname} title={title} onLogout={logout}>
      <Notice message={successMessage} onDismiss={() => setSuccessMessage("")} />
      {!isDetail ? (
        <>
          <div className="clients-page-heading">
            <div><span className="page-overline">YOUR RELATIONSHIPS</span><h1>Clients</h1><p>Keep company details, key people, and relationship health together.</p></div>
            <button className="primary-button add-client-button" type="button" onClick={() => openDialog("createClient")}><span aria-hidden="true">+</span> Add client</button>
          </div>
          {canImportExport && <ClientCsvTools token={token} clients={clients} clientsLoading={clientsLoading} clientsError={clientsError} onImportComplete={() => setClientListReload((value) => value + 1)} />}
          <div className="clients-toolbar">
            <label className="client-search">
              <span aria-hidden="true">⌕</span>
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search clients by company, email, or phone" aria-label="Search clients" />
            </label>
            <span className="clients-count">{clientsLoading ? "Loading clients" : `${visibleClients.length} ${visibleClients.length === 1 ? "client" : "clients"}`}</span>
          </div>

          {clientsError && <div className="list-error" role="alert"><p>{clientsError}</p><button type="button" onClick={() => setClientListReload((value) => value + 1)}>Try again</button></div>}
          {clientsLoading ? <LoadingCards /> : clientsError ? null : visibleClients.length === 0 ? (
            <EmptyClients hasSearch={Boolean(query.trim())} onAdd={() => openDialog("createClient")} />
          ) : (
            <div className="client-list">{visibleClients.map((item) => <ClientCard key={item._id} client={item} />)}</div>
          )}
        </>
      ) : clientLoading && !currentClient ? (
        <div className="detail-loading" role="status" aria-label="Loading client details"><span /><span /><span /></div>
      ) : clientError && !currentClient ? (
        <div className="list-error detail-load-error" role="alert"><p>{clientError}</p><button type="button" onClick={() => setDetailReload((value) => value + 1)}>Try again</button><AppLink href="/clients">Back to clients</AppLink></div>
      ) : currentClient ? (
        <ClientDetail
          client={currentClient}
          token={token}
          user={user}
          contacts={contacts}
          contactsLoading={contactsLoading}
          contactsError={contactsError}
          clientError={clientError}
          canDelete={canDelete}
          isDeletingClient={isDeletingClient}
          onRetryClient={() => setDetailReload((value) => value + 1)}
          onEditClient={() => openDialog("editClient")}
          onDeleteClient={deleteClient}
          onAddContact={() => openDialog("createContact")}
          onEditContact={(contact) => openDialog("editContact", contact)}
          onDeleteContact={deleteContact}
          onRetryContacts={() => setContactsReload((value) => value + 1)}
          onClientUpdated={(updatedClient) => {
            setClient(updatedClient);
            setLoadedClientId(clientId);
            setClients((current) => current.map((item) => item._id === updatedClient._id ? updatedClient : item));
          }}
          deletingContact={deletingContact}
        />
      ) : null}

      {dialogMode && (
        <RecordDialog
          title={dialogMode === "createClient" ? "Add a client" : dialogMode === "editClient" ? "Edit client" : dialogMode === "createContact" ? "Add a contact" : "Edit contact"}
          description={dialogMode.includes("Client") || dialogMode.endsWith("Client") ? "Keep company information current for your workspace." : "Add the right people to this client relationship."}
          onClose={closeDialog}
        >
          {dialogMode.endsWith("Client") ? (
            <ClientForm
              key={`${dialogMode}-${currentClient?._id || "new"}`}
              initialClient={dialogMode === "editClient" ? currentClient : null}
              isSubmitting={isSubmitting}
              formError={modalError}
              onCancel={closeDialog}
              onSubmit={saveClient}
            />
          ) : (
            <ContactForm
              key={`${dialogMode}-${editingContact?._id || "new"}`}
              initialContact={dialogMode === "editContact" ? editingContact : null}
              isSubmitting={isSubmitting}
              formError={modalError}
              onCancel={closeDialog}
              onSubmit={saveContact}
            />
          )}
        </RecordDialog>
      )}
    </WorkspaceLayout>
  );
}
