import { useState } from "react";
import TextField from "./TextField.jsx";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validate(values) {
  const errors = {};
  if (!values.name.trim()) errors.name = "Contact name is required.";
  else if (values.name.trim().length > 120) errors.name = "Use 120 characters or fewer.";
  if (values.email.trim() && !EMAIL_PATTERN.test(values.email.trim())) errors.email = "Enter a valid email address.";
  else if (values.email.trim().length > 254) errors.email = "Use 254 characters or fewer.";
  if (values.phoneNumber.length > 50) errors.phoneNumber = "Use 50 characters or fewer.";
  if (values.jobTitle.length > 120) errors.jobTitle = "Use 120 characters or fewer.";
  return errors;
}

export default function ContactForm({ initialContact, isSubmitting, formError, onCancel, onSubmit }) {
  const [values, setValues] = useState({
    name: initialContact?.name || "",
    email: initialContact?.email || "",
    phoneNumber: initialContact?.phoneNumber || "",
    jobTitle: initialContact?.jobTitle || "",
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
      name: values.name.trim(),
      email: values.email.trim(),
      phoneNumber: values.phoneNumber.trim(),
      jobTitle: values.jobTitle.trim(),
    });
  }

  return (
    <form className="record-form" onSubmit={submit} noValidate>
      {formError && <div className="record-form-alert" role="alert">{formError}</div>}
      <div className="record-form-grid contact-form-grid">
        <TextField id="contact-name" name="name" label="Full name" placeholder="Jordan Lee" value={values.name} onChange={update} error={errors.name} maxLength={120} autoComplete="name" autoFocus required />
        <TextField id="contact-job-title" name="jobTitle" label="Job title" placeholder="Account director" value={values.jobTitle} onChange={update} error={errors.jobTitle} maxLength={120} />
        <TextField id="contact-email" name="email" type="email" label="Email address" placeholder="jordan@company.com" value={values.email} onChange={update} error={errors.email} autoComplete="email" maxLength={254} />
        <TextField id="contact-phone" name="phoneNumber" type="tel" label="Phone number" placeholder="+1 (555) 000-0000" value={values.phoneNumber} onChange={update} error={errors.phoneNumber} maxLength={50} />
      </div>
      <div className="record-form-actions">
        <button className="secondary-button" type="button" onClick={onCancel} disabled={isSubmitting}>Cancel</button>
        <button className="primary-button" type="submit" disabled={isSubmitting}>
          {isSubmitting ? <><span className="spinner" /> Saving…</> : initialContact ? "Save changes" : "Add contact"}
        </button>
      </div>
    </form>
  );
}
