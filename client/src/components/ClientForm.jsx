import { useState } from "react";
import TextField from "./TextField.jsx";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function dateForInput(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function validate(values) {
  const errors = {};
  if (!values.companyName.trim()) errors.companyName = "Company name is required.";
  else if (values.companyName.trim().length > 160) errors.companyName = "Use 160 characters or fewer.";
  if (values.email.trim() && !EMAIL_PATTERN.test(values.email.trim())) errors.email = "Enter a valid email address.";
  else if (values.email.trim().length > 254) errors.email = "Use 254 characters or fewer.";
  if (values.phoneNumber.length > 50) errors.phoneNumber = "Use 50 characters or fewer.";
  if (values.website.trim()) {
    try {
      const website = new URL(values.website.trim());
      if (!["http:", "https:"].includes(website.protocol)) throw new Error("invalid protocol");
    } catch {
      errors.website = "Enter a valid website URL, including https://.";
    }
    if (values.website.trim().length > 2048) errors.website = "Use 2048 characters or fewer.";
  }
  if (values.address.length > 500) errors.address = "Use 500 characters or fewer.";
  return errors;
}

export default function ClientForm({ initialClient, isSubmitting, formError, onCancel, onSubmit }) {
  const [values, setValues] = useState({
    companyName: initialClient?.companyName || "",
    email: initialClient?.email || "",
    phoneNumber: initialClient?.phoneNumber || "",
    website: initialClient?.website || "",
    address: initialClient?.address || "",
    contractRenewalDate: dateForInput(initialClient?.contractRenewalDate),
  });
  const [errors, setErrors] = useState({});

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
      companyName: values.companyName.trim(),
      email: values.email.trim(),
      phoneNumber: values.phoneNumber.trim(),
      website: values.website.trim(),
      address: values.address.trim(),
      contractRenewalDate: values.contractRenewalDate || null,
    });
  }

  return (
    <form className="record-form" onSubmit={submit} noValidate>
      {formError && <div className="record-form-alert" role="alert">{formError}</div>}
      <div className="record-form-grid">
        <TextField id="client-company-name" name="companyName" label="Company name" placeholder="Northstar Studio" value={values.companyName} onChange={update} error={errors.companyName} maxLength={160} autoFocus required />
        <TextField id="client-email" name="email" type="email" label="Email address" placeholder="hello@company.com" value={values.email} onChange={update} error={errors.email} autoComplete="email" maxLength={254} />
        <TextField id="client-phone" name="phoneNumber" type="tel" label="Phone number" placeholder="+1 (555) 000-0000" value={values.phoneNumber} onChange={update} error={errors.phoneNumber} maxLength={50} />
        <TextField id="client-website" name="website" type="url" label="Website" placeholder="https://company.com" value={values.website} onChange={update} error={errors.website} maxLength={2048} />
        <TextField id="client-renewal-date" name="contractRenewalDate" type="date" label="Contract renewal date" value={values.contractRenewalDate} onChange={update} error={errors.contractRenewalDate} />
        <div className="field record-address-field">
          <label htmlFor="client-address">Address</label>
          <textarea id="client-address" name="address" placeholder="Street, city, region" value={values.address} onChange={update} maxLength={500} aria-invalid={Boolean(errors.address)} aria-describedby={errors.address ? "client-address-error" : undefined} />
          {errors.address && <span className="field-message" id="client-address-error">{errors.address}</span>}
        </div>
      </div>
      <div className="record-form-actions">
        <button className="secondary-button" type="button" onClick={onCancel} disabled={isSubmitting}>Cancel</button>
        <button className="primary-button" type="submit" disabled={isSubmitting}>
          {isSubmitting ? <><span className="spinner" /> Saving…</> : initialClient ? "Save changes" : "Add client"}
        </button>
      </div>
    </form>
  );
}
