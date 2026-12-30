import React, { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { HelpCircle, ShieldAlert } from 'lucide-react';
import { PublicShell } from '../../components/layout';
import {
  Accordion,
  Alert,
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Panel,
  SearchField,
  Select,
  Tabs,
  TextArea,
  TextField,
  type TabItem,
} from '../../components/ui';
import {
  INITIAL_CONTACT_VALUES,
  filterFaqEntries,
  validateContactField,
  validateContactForm,
  type ContactFormErrors,
  type ContactFormValues,
  type ContactTabId,
  type FaqEntry,
} from './publicLogic';

const CONTACT_TABS: TabItem[] = [
  { id: 'general', label: 'General' },
  { id: 'partnership', label: 'Partnership' },
  { id: 'research', label: 'Research collaboration' },
  { id: 'support', label: 'Support' },
];

const PROBLEM_TYPES = [
  { value: 'login-access', label: 'Account or sign-in difficulty' },
  { value: 'broken-link', label: 'Broken Research Hub source link or file' },
  { value: 'privacy-concern', label: 'Privacy or coordinate masking question' },
  { value: 'accessibility', label: 'Accessibility or assistive-tech barrier' },
  { value: 'bug', label: 'Display bug or chart/map glitch' },
];

const FAQ_ENTRIES: FaqEntry[] = [
  {
    id: 'faq-real-data',
    topic: 'Data provenance',
    question: 'What data on this site is real versus sample or simulated?',
    answer:
      'Every station reading, community report, forecast, impact metric, and Research Hub item displays explicit origin tags separating measured, imported, community-reported, calculated, and inferred data.',
  },
  {
    id: 'faq-report-visibility',
    topic: 'Privacy',
    question: 'Who can see my community observation report?',
    answer:
      'Public map and community pages show only approximate ±250 m or ±500 m area zones, stripped photos, and a default "Community member" attribution. Exact coordinates and audit details are restricted to reviewers and administrators unless you explicitly opt in.',
  },
  {
    id: 'faq-verification',
    topic: 'Verification',
    question: 'How does community verification work?',
    answer:
      'Trained volunteer reviewers evaluate each observation against the TS-1 rubric (location plausibility, description clarity, corroboration, and safety compliance). "Community-verified" indicates the record passed platform checks—never scientific or regulatory certification.',
  },
  {
    id: 'faq-ai',
    topic: 'AI limitations',
    question: 'What does AI actually do inside EcoSphere AI?',
    answer:
      'AI models provide structured risk indications, short-horizon trend forecasts with 80% and 95% intervals, and evidence-linked recommendations with a "Why this?" rationale. Missing inputs never default to low risk, and AI output is never presented as a certified verdict.',
  },
  {
    id: 'faq-delete',
    topic: 'Accounts',
    question: 'How do I delete my account and manage personal reports?',
    answer:
      'In a connected environment, Account Settings provides a two-step typed confirmation to delete account credentials while explaining how anonymised verified research records are retained or withdrawn. In this local environment, role switching stays strictly in browser session memory.',
  },
  {
    id: 'faq-emergency',
    topic: 'Safety',
    question: 'Can I use EcoSphere AI to report urgent chemical spills or emergencies?',
    answer:
      'No. EcoSphere AI is not an emergency service and reports are not monitored 24/7. Contact local emergency services or environmental authorities immediately for active hazards, fires, chemical spills, or public health emergencies.',
  },
];

export const ContactPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as ContactTabId) || 'general';
  const activeTab: ContactTabId = ['general', 'partnership', 'research', 'support'].includes(initialTab)
    ? initialTab
    : 'general';

  const [values, setValues] = useState<ContactFormValues>(INITIAL_CONTACT_VALUES);
  const [errors, setErrors] = useState<ContactFormErrors>({});
  const [submittedDemoNotice, setSubmittedDemoNotice] = useState(false);
  const [faqQuery, setFaqQuery] = useState('');

  const formRef = useRef<HTMLFormElement>(null);

  const handleTabChange = (nextId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', nextId);
    setSearchParams(next, { replace: true });
    setErrors({});
    setSubmittedDemoNotice(false);
  };

  const updateField = <K extends keyof ContactFormValues>(field: K, value: ContactFormValues[K]) => {
    setValues((prev) => {
      const nextValues = { ...prev, [field]: value };
      if (errors[field]) {
        const nextErr = validateContactField(activeTab, field, nextValues);
        setErrors((prevErr) => ({ ...prevErr, [field]: nextErr }));
      }
      return nextValues;
    });
    if (submittedDemoNotice) setSubmittedDemoNotice(false);
  };

  const handleBlur = (field: keyof ContactFormValues) => {
    const err = validateContactField(activeTab, field, values);
    setErrors((prev) => ({ ...prev, [field]: err }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validationErrors = validateContactForm(activeTab, values);
    setErrors(validationErrors);

    const errorKeys = Object.keys(validationErrors) as Array<keyof ContactFormValues>;
    if (errorKeys.length > 0) {
      setSubmittedDemoNotice(false);
      // Focus the first invalid control (§20.5)
      const firstInvalid = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], input[type="checkbox"]');
      firstInvalid?.focus();
      return;
    }

    // §9.7 Strictly show demo validation notice — NEVER "Message sent"
    setSubmittedDemoNotice(true);
  };

  const filteredFaqs = useMemo(() => filterFaqEntries(FAQ_ENTRIES, faqQuery), [faqQuery]);

  return (
    <PublicShell>
      <div className="space-y-14 md:space-y-16">
        {/* Header */}
        <header className="space-y-3 border-b border-[var(--color-border-subtle)] pb-8">
          <div className="flex flex-wrap items-center gap-2">
            <span className="type-eyebrow text-[var(--color-text-accent)]">
              Contact · Support · FAQ
            </span>
          </div>
          <h1 tabIndex={-1} className="type-display-l text-[var(--color-text-primary)] outline-none">
            Get in touch or inspect common questions
          </h1>
          <p className="type-body-l text-[var(--color-text-secondary)] max-w-[66ch]">
            Choose the enquiry category that best fits your question. In this demonstration prototype,
            inputs validate locally without connecting to an external email delivery service.
          </p>
        </header>

        {/* 5 / 7 Split (§9.7) */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          {/* Left 5: Guidance & expected next steps */}
          <div className="lg:col-span-5 space-y-6">
            <Panel eyebrow="Before you write" title="How enquiries are routed">
              <ol className="space-y-4 type-body-s text-[var(--color-text-secondary)]">
                <li>
                  <strong className="text-[var(--color-text-primary)] block">
                    1. Category triage
                  </strong>
                  General questions, potential basin partnerships, research dataset access, and bug
                  reports route to separate queues when a backend delivery service is connected.
                </li>
                <li>
                  <strong className="text-[var(--color-text-primary)] block">
                    2. Privacy &amp; minimal data
                  </strong>
                  Please do not paste sensitive private personal information, exact home coordinates,
                  or unredacted photographs of third parties into public support descriptions.
                </li>
                <li>
                  <strong className="text-[var(--color-text-primary)] block">
                    3. Delivery channel status
                  </strong>
                  No external email address or ticketing inbox is configured in this prototype
                  environment; forms stop after local field validation.
                </li>
              </ol>
            </Panel>

            <Alert
              tone="warning"
              title="Urgent environmental hazards"
              message="Do not use this form for chemical spills, fires, illegal dumping in progress, or immediate threats. Contact local emergency or regulatory response teams first."
            />

            <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-2 type-body-s text-[var(--color-text-secondary)]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--color-text-primary)]">
                <ShieldAlert className="h-4 w-4 text-[var(--color-action-primary)]" aria-hidden="true" />
                Looking for Research Hub resources?
              </span>
              <p>
                Explore sample datasets, provenance dictionaries, and submission instructions inside{' '}
                <Link to="/research" className="text-[var(--color-link)] hover:underline underline-offset-4">
                  the Research Hub
                </Link>
                .
              </p>
            </div>
          </div>

          {/* Right 7: Tabbed Form (§9.7) */}
          <div className="lg:col-span-7">
            <Panel title="Enquiry form" eyebrow="Prototype validation only">
              <div className="space-y-6">
                <Tabs
                  ariaLabel="Contact enquiry categories"
                  items={CONTACT_TABS}
                  activeId={activeTab}
                  onChange={handleTabChange}
                />

                {submittedDemoNotice && (
                  <Alert
                    tone="info"
                    title="Local validation completed"
                    message="Your message was validated locally (external email delivery is not connected)."
                  />
                )}

                <form ref={formRef} noValidate onSubmit={handleSubmit} className="space-y-5">
                  {activeTab !== 'support' && (
                    <TextField
                      label="Your name"
                      value={values.name}
                      onChange={(e) => updateField('name', e.target.value)}
                      onBlur={() => handleBlur('name')}
                      error={errors.name}
                      placeholder="Example Participant"
                      required
                    />
                  )}

                  <TextField
                    label="Email address"
                    type="email"
                    value={values.email}
                    onChange={(e) => updateField('email', e.target.value)}
                    onBlur={() => handleBlur('email')}
                    error={errors.email}
                    hint="Validated locally in this browser."
                    placeholder="name@example.org"
                    required
                  />

                  {activeTab === 'general' && (
                    <TextField
                      label="Subject"
                      value={values.subject}
                      onChange={(e) => updateField('subject', e.target.value)}
                      onBlur={() => handleBlur('subject')}
                      error={errors.subject}
                      placeholder="Brief summary of your question"
                      required
                    />
                  )}

                  {activeTab === 'partnership' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <TextField
                        label="Organisation or community group"
                        value={values.organisation}
                        onChange={(e) => updateField('organisation', e.target.value)}
                        onBlur={() => handleBlur('organisation')}
                        error={errors.organisation}
                        placeholder="Watershed Friends Group"
                        required
                      />
                      <TextField
                        label="Area of interest"
                        value={values.areaOfInterest}
                        onChange={(e) => updateField('areaOfInterest', e.target.value)}
                        onBlur={() => handleBlur('areaOfInterest')}
                        error={errors.areaOfInterest}
                        placeholder="Basin monitoring pilot"
                        required
                      />
                    </div>
                  )}

                  {activeTab === 'research' && (
                    <div className="space-y-4">
                      <TextField
                        label="Institution or affiliation"
                        isOptional
                        value={values.institution}
                        onChange={(e) => updateField('institution', e.target.value)}
                        placeholder="Optional academic or independent group"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <TextField
                          label="Research topic"
                          value={values.researchTopic}
                          onChange={(e) => updateField('researchTopic', e.target.value)}
                          onBlur={() => handleBlur('researchTopic')}
                          error={errors.researchTopic}
                          placeholder="e.g. Water Quality, Soil Health"
                          required
                        />
                        <TextField
                          label="Data needs"
                          isOptional
                          value={values.dataNeeds}
                          onChange={(e) => updateField('dataNeeds', e.target.value)}
                          placeholder="Metadata schema, CSV sample"
                        />
                      </div>
                    </div>
                  )}

                  {activeTab === 'support' && (
                    <div className="space-y-4">
                      <Select
                        label="Problem type"
                        value={values.problemType}
                        onChange={(e) => updateField('problemType', e.target.value)}
                        onBlur={() => handleBlur('problemType')}
                        error={errors.problemType}
                        placeholder="Choose a problem category"
                        options={PROBLEM_TYPES}
                        required
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <TextField
                          label="Page affected"
                          isOptional
                          value={values.pageAffected}
                          onChange={(e) => updateField('pageAffected', e.target.value)}
                          placeholder="/research or /impact"
                        />
                        <TextField
                          label="Screenshot reference"
                          isOptional
                          value={values.screenshotName}
                          onChange={(e) => updateField('screenshotName', e.target.value)}
                          placeholder="File note (attachment storage not connected)"
                        />
                      </div>
                    </div>
                  )}

                  <TextArea
                    label={activeTab === 'support' ? 'Description of what happened' : 'Message'}
                    value={values.message}
                    onChange={(e) => updateField('message', e.target.value)}
                    onBlur={() => handleBlur('message')}
                    error={errors.message}
                    placeholder={
                      activeTab === 'support'
                        ? 'Describe the steps, what appeared, and what you expected...'
                        : 'Share context about your enquiry (at least 10 characters)...'
                    }
                    maxLength={1500}
                    required
                  />

                  <Checkbox
                    label="I understand this form validates inputs locally before sending."
                    description="Enquiry messages remain local until an outbound mail service is connected."
                    checked={values.consent}
                    onChange={(checked) => updateField('consent', checked)}
                    error={errors.consent}
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--color-border-subtle)]">
                    <span className="type-body-s text-[var(--color-text-muted)]">
                      Fields marked without “(optional)” are required.
                    </span>
                    <Button type="submit" variant="primary" size="md">
                      Validate message
                    </Button>
                  </div>
                </form>
              </div>
            </Panel>
          </div>
        </section>

        {/* Searchable FAQ Accordion (§9.7) */}
        <section aria-labelledby="faq-heading" className="space-y-6 border-t border-[var(--color-border-subtle)] pt-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <span className="type-eyebrow text-[var(--color-text-accent)] inline-flex items-center gap-1.5">
                <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Frequently asked questions
              </span>
              <h2 id="faq-heading" className="type-display-s text-[var(--color-text-primary)]">
                Plain answers about data, privacy, and limits
              </h2>
            </div>

            <div className="w-full md:w-[340px]">
              <SearchField
                label="Filter FAQ questions"
                value={faqQuery}
                onChange={setFaqQuery}
                placeholder="Search privacy, AI, verification, or emergencies"
              />
            </div>
          </div>

          {filteredFaqs.length === 0 ? (
            <EmptyState
              variant="panel"
              icon="search"
              title={`No FAQ answers match "${faqQuery}".`}
              reason="Try clearing the search query or searching for provenance, privacy, verification, or emergency."
              action={{ label: 'Clear FAQ search', onClick: () => setFaqQuery('') }}
            />
          ) : (
            <Accordion
              key={faqQuery}
              allowMultiple
              defaultOpenIds={[filteredFaqs[0].id]}
              items={filteredFaqs.map((faq) => ({
                id: faq.id,
                title: faq.question,
                summary: faq.topic,
                content: <p className="type-body-m text-[var(--color-text-secondary)]">{faq.answer}</p>,
              }))}
            />
          )}
        </section>
      </div>
    </PublicShell>
  );
};
