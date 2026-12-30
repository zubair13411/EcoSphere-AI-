import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  Compass,
  Lock,
  Pencil,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  type AvatarPreset,
  DEMO_AREA_SUGGESTIONS,
  ENVIRONMENTAL_TOPIC_OPTIONS,
  type EnvironmentalTopic,
  type OnboardingStatus,
  PARTICIPATION_OPTIONS,
  type ParticipationType,
  type ProfileEditDraft,
  type ProfileErrors,
  validateProfileDraft,
} from '../../app/auth/authLogic';
import { useAuth } from '../../app/authContext';
import { ROLE_LABELS } from '../../app/roles';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Panel,
  TextArea,
  TextField,
  Toggle,
  useToast,
} from '../../components/ui';
import { cn } from '../../utils/ui';
import { AvatarGlyph } from './AvatarGlyph';

const AVATAR_PRESET_OPTIONS: Array<{ id: AvatarPreset; label: string }> = [
  { id: 'initials', label: 'Forest' },
  { id: 'contour', label: 'Watershed' },
  { id: 'eucalyptus', label: 'Canopy' },
  { id: 'ochre', label: 'Soil' },
];

const ONBOARDING_BADGE: Record<
  OnboardingStatus,
  { text: string; tone: 'success' | 'warning' | 'info' | 'neutral' }
> = {
  completed: { text: 'Completed', tone: 'success' },
  in_progress: { text: 'In progress', tone: 'info' },
  skipped: { text: 'Paused / skipped', tone: 'warning' },
  not_started: { text: 'Not started', tone: 'neutral' },
};

function toDraft(profile: ReturnType<typeof useAuth>['profile']): ProfileEditDraft {
  return {
    displayName: profile.displayName,
    bio: profile.bio,
    areaOfInterest: profile.areaOfInterest,
    environmentalInterests: [...profile.environmentalInterests],
    participationPreferences: [...profile.participationPreferences],
    experienceNote: profile.experienceNote,
    affiliation: profile.affiliation,
    expertiseText: profile.expertise.join(', '),
    publicResearchProfile: profile.publicResearchProfile,
    avatarPreset: profile.avatarPreset,
    avatarDataUrl: profile.avatarDataUrl,
  };
}

function formatUtcTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-GB', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    });
  } catch {
    return iso;
  }
}

export const ProfilePage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { profile, onboarding, roles, updateProfile } = useAuth();
  const { pushToast } = useToast();

  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<ProfileEditDraft>(() => toDraft(profile));
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Sync draft when persona switches while not actively editing
  useEffect(() => {
    if (!isEditing) {
      setDraft(toDraft(profile));
      setErrors({});
      setUploadError(null);
      setSaveError(null);
    }
  }, [isEditing, profile]);

  const isDirty = useMemo(() => {
    if (!isEditing) return false;
    const baseline = toDraft(profile);
    return JSON.stringify(draft) !== JSON.stringify(baseline);
  }, [draft, isEditing, profile]);

  const handleCancel = () => {
    setDraft(toDraft(profile));
    setErrors({});
    setUploadError(null);
    setSaveError(null);
    setIsEditing(false);
  };

  const handleToggleTopic = (topicId: EnvironmentalTopic) => {
    setDraft((prev) => ({
      ...prev,
      environmentalInterests: prev.environmentalInterests.includes(topicId)
        ? prev.environmentalInterests.filter((t) => t !== topicId)
        : [...prev.environmentalInterests, topicId],
    }));
  };

  const handleToggleParticipation = (partId: ParticipationType) => {
    setDraft((prev) => ({
      ...prev,
      participationPreferences: prev.participationPreferences.includes(partId)
        ? prev.participationPreferences.filter((p) => p !== partId)
        : [...prev.participationPreferences, partId],
    }));
  };

  const handleAvatarFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('Choose a PNG, JPG, or WebP image file.');
      return;
    }
    if (file.size > 150 * 1024) {
      setUploadError('Choose an image smaller than 150 KB for local browser preview storage.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDraft((prev) => ({ ...prev, avatarDataUrl: reader.result as string }));
      }
    };
    reader.onerror = () => {
      setUploadError('Could not read the selected image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);

    const validation = validateProfileDraft(draft);
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }

    setErrors({});
    setIsSaving(true);
    try {
      const expertiseList = draft.expertiseText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 8);

      const res = await updateProfile({
        displayName: draft.displayName,
        bio: draft.bio,
        areaOfInterest: draft.areaOfInterest,
        environmentalInterests: draft.environmentalInterests,
        participationPreferences: draft.participationPreferences,
        experienceNote: draft.experienceNote,
        affiliation: draft.affiliation,
        expertise: expertiseList,
        publicResearchProfile: draft.publicResearchProfile,
        avatarPreset: draft.avatarPreset,
        avatarDataUrl: draft.avatarDataUrl,
      });

      if (!res.ok) {
        setSaveError(res.error ?? 'Could not save profile changes. Please retry.');
        return;
      }

      setIsEditing(false);
      pushToast({
        tone: 'success',
        message: 'Profile updated in local browser storage.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const onboardingMeta = ONBOARDING_BADGE[onboarding.status];
  const canHighlightResearch = roles.includes('researcher') || roles.includes('admin');

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Profile Column */}
        <div className="lg:col-span-8 space-y-6">
          {saveError && (
            <Alert tone="error" isUrgent title="Unable to save profile" message={saveError} />
          )}

          {isDirty && (
            <Alert
              tone="warning"
              title="Unsaved profile edits"
              message="Save changes to update your display name and profile details, or Cancel to keep the saved version."
            />
          )}

          <Panel
            title={isEditing ? 'Edit profile' : profile.displayName}
            eyebrow="Workspace Identity"
            actions={
              !isEditing ? (
                <Button
                  variant="secondary"
                  size="md"
                  leadingIcon={<Pencil className="h-4 w-4" />}
                  onClick={() => setIsEditing(true)}
                >
                  Edit profile
                </Button>
              ) : undefined
            }
          >
            {isEditing ? (
              <form onSubmit={handleSave} className="space-y-6" noValidate>
                {/* Avatar Picker */}
                <div className="p-4 rounded-[var(--radius-m)] bg-[var(--color-bg-sunken)]/60 border border-[var(--color-border-subtle)] space-y-4">
                  <div className="flex flex-wrap items-center gap-4">
                    <AvatarGlyph
                      displayName={draft.displayName || profile.displayName}
                      preset={draft.avatarPreset}
                      dataUrl={draft.avatarDataUrl}
                      size="lg"
                    />
                    <div className="space-y-1.5">
                      <p className="type-label text-[var(--color-text-primary)]">Profile badge &amp; photo</p>
                      <p className="type-body-s text-[var(--color-text-muted)]">
                        Choose a geometric preset or upload a small local image preview (&le;150 KB, stored only in this browser).
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <label className="inline-flex items-center gap-2 px-3 py-1.5 min-h-[36px] rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-label text-[var(--color-text-primary)] cursor-pointer hover:bg-[var(--color-bg-sunken)]">
                          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Upload image</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={handleAvatarFile}
                            className="sr-only"
                          />
                        </label>
                        {draft.avatarDataUrl && (
                          <Button
                            type="button"
                            variant="tertiary"
                            size="sm"
                            onClick={() => setDraft((prev) => ({ ...prev, avatarDataUrl: null }))}
                          >
                            Remove photo
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>

                  {uploadError && (
                    <Alert tone="error" isUrgent title="Image not applied" message={uploadError} />
                  )}

                  <div className="flex flex-wrap gap-2">
                    {AVATAR_PRESET_OPTIONS.map((opt) => {
                      const active = !draft.avatarDataUrl && draft.avatarPreset === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              avatarPreset: opt.id,
                              avatarDataUrl: null,
                            }))
                          }
                          className={cn(
                            'inline-flex items-center gap-2 px-3 py-1.5 rounded-[var(--radius-s)] border type-body-s transition-colors',
                            active
                              ? 'border-[var(--color-action-primary)] bg-[var(--color-bg-selected)] text-[var(--color-text-primary)] font-semibold'
                              : 'border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)]',
                          )}
                        >
                          <AvatarGlyph
                            displayName={draft.displayName || profile.displayName}
                            preset={opt.id}
                            size="sm"
                          />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <TextField
                    label="Display name"
                    value={draft.displayName}
                    onChange={(e) => setDraft((prev) => ({ ...prev, displayName: e.target.value }))}
                    error={errors.displayName}
                    required
                  />
                  <TextField
                    label="Account email"
                    value={profile.email || 'Not linked (local workspace)'}
                    disabled
                    hint="Email addresses are managed under Account Settings."
                  />
                </div>

                <TextArea
                  label="Short bio"
                  isOptional
                  maxLength={400}
                  value={draft.bio}
                  onChange={(e) => setDraft((prev) => ({ ...prev, bio: e.target.value }))}
                  hint="Describe the watersheds, ecosystems, or observations you follow."
                  error={errors.bio}
                />

                <div className="space-y-2.5">
                  <TextField
                    label="Area of interest"
                    isOptional
                    value={draft.areaOfInterest}
                    onChange={(e) => setDraft((prev) => ({ ...prev, areaOfInterest: e.target.value }))}
                    hint="Use a watershed, neighbourhood, or city name — never enter a home street address."
                    error={errors.areaOfInterest}
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {DEMO_AREA_SUGGESTIONS.map((area) => (
                      <button
                        key={area}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, areaOfInterest: area }))}
                        className={cn(
                          'px-2.5 py-1 rounded-[var(--radius-xs)] border type-body-s transition-colors',
                          draft.areaOfInterest === area
                            ? 'border-[var(--color-action-primary)] bg-[var(--color-bg-selected)] text-[var(--color-text-primary)] font-medium'
                            : 'border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]',
                        )}
                      >
                        {area}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="type-label text-[var(--color-text-primary)]">Environmental topics</p>
                  <div className="flex flex-wrap gap-2">
                    {ENVIRONMENTAL_TOPIC_OPTIONS.map((topic) => {
                      const selected = draft.environmentalInterests.includes(topic.id);
                      return (
                        <button
                          key={topic.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => handleToggleTopic(topic.id)}
                          className={cn(
                            'px-3 py-1.5 min-h-[38px] rounded-[var(--radius-s)] border type-body-s transition-colors',
                            selected
                              ? 'border-[var(--color-action-primary)] bg-[var(--color-bg-selected)] text-[var(--color-text-primary)] font-semibold'
                              : 'border-[var(--color-border-control)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)]',
                          )}
                        >
                          {topic.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <p className="type-label text-[var(--color-text-primary)]">
                    Preferred participation
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                    {PARTICIPATION_OPTIONS.map((opt) => (
                      <Checkbox
                        key={opt.id}
                        label={opt.label}
                        checked={draft.participationPreferences.includes(opt.id)}
                        onChange={() => handleToggleParticipation(opt.id)}
                      />
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[var(--color-border-subtle)]">
                  <TextField
                    label="Affiliation"
                    isOptional
                    value={draft.affiliation}
                    onChange={(e) => setDraft((prev) => ({ ...prev, affiliation: e.target.value }))}
                    hint="Displayed with a 'Self-declared' badge."
                    error={errors.affiliation}
                  />
                  <TextField
                    label="Expertise keywords"
                    isOptional
                    value={draft.expertiseText}
                    onChange={(e) => setDraft((prev) => ({ ...prev, expertiseText: e.target.value }))}
                    hint="Comma-separated topics (e.g. Hydrology, Soil health)."
                  />
                </div>

                {canHighlightResearch && (
                  <div className="p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/50">
                    <Toggle
                      label="Show my research profile publicly"
                      description="Allows your self-declared affiliation and published outputs to appear in the Research Hub directory."
                      isOn={draft.publicResearchProfile}
                      onChange={(next) =>
                        setDraft((prev) => ({ ...prev, publicResearchProfile: next }))
                      }
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-[var(--color-border-subtle)]">
                  <Button type="button" variant="secondary" onClick={handleCancel} disabled={isSaving}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" isLoading={isSaving}>
                    Save profile
                  </Button>
                </div>
              </form>
            ) : (
              <div className="space-y-6">
                <div className="flex flex-wrap items-start gap-4">
                  <AvatarGlyph
                    displayName={profile.displayName}
                    preset={profile.avatarPreset}
                    dataUrl={profile.avatarDataUrl}
                    size="lg"
                  />
                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {roles.map((r) => (
                        <Badge key={r} text={ROLE_LABELS[r]} tone="info" size="sm" />
                      ))}
                      {profile.affiliation && (
                        <Badge text="Affiliation: Self-declared" tone="neutral" size="sm" />
                      )}
                    </div>
                    <p className="type-body-s text-[var(--color-text-muted)]">
                      {profile.email || 'No email linked in visitor preview'}
                    </p>
                    <p className="type-body-m text-[var(--color-text-secondary)]">
                      {profile.bio || 'No bio added yet. Select Edit profile to add a short introduction.'}
                    </p>
                  </div>
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[var(--color-border-subtle)]">
                  <div>
                    <dt className="type-eyebrow text-[var(--color-text-muted)]">Area of interest</dt>
                    <dd className="mt-1 type-body-m text-[var(--color-text-primary)]">
                      {profile.areaOfInterest || 'Not set yet'}
                    </dd>
                  </div>
                  <div>
                    <dt className="type-eyebrow text-[var(--color-text-muted)]">
                      Affiliation {profile.affiliation ? '(Self-declared)' : ''}
                    </dt>
                    <dd className="mt-1 type-body-m text-[var(--color-text-primary)]">
                      {profile.affiliation || 'None specified'}
                    </dd>
                  </div>
                  <div>
                    <dt className="type-eyebrow text-[var(--color-text-muted)]">Environmental topics</dt>
                    <dd className="mt-1.5 flex flex-wrap gap-1.5">
                      {profile.environmentalInterests.length > 0 ? (
                        profile.environmentalInterests.map((id) => {
                          const match = ENVIRONMENTAL_TOPIC_OPTIONS.find((t) => t.id === id);
                          return (
                            <Badge key={id} text={match?.label ?? id} tone="neutral" size="sm" />
                          );
                        })
                      ) : (
                        <span className="type-body-s text-[var(--color-text-muted)]">None selected</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="type-eyebrow text-[var(--color-text-muted)]">Participation focus</dt>
                    <dd className="mt-1.5 flex flex-wrap gap-1.5">
                      {profile.participationPreferences.length > 0 ? (
                        profile.participationPreferences.map((id) => {
                          const match = PARTICIPATION_OPTIONS.find((p) => p.id === id);
                          return (
                            <Badge key={id} text={match?.label ?? id} tone="neutral" size="sm" />
                          );
                        })
                      ) : (
                        <span className="type-body-s text-[var(--color-text-muted)]">None selected</span>
                      )}
                    </dd>
                  </div>
                </dl>

                {profile.expertise.length > 0 && (
                  <div className="pt-4 border-t border-[var(--color-border-subtle)] space-y-1.5">
                    <p className="type-eyebrow text-[var(--color-text-muted)]">Expertise keywords</p>
                    <div className="flex flex-wrap gap-1.5">
                      {profile.expertise.map((item) => (
                        <Badge key={item} text={item} tone="neutral" size="sm" />
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-4 border-t border-[var(--color-border-subtle)] flex flex-wrap gap-6 type-body-s text-[var(--color-text-muted)]">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                    Created: {formatUtcTimestamp(profile.createdAt)}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                    Last updated: {formatUtcTimestamp(profile.updatedAt)}
                  </span>
                </div>
              </div>
            )}
          </Panel>

          {/* Activity History Honest Placeholder */}
          <Panel
            title="Contribution & review history"
            eyebrow="Workspace Activity"
            actions={<Badge text="Phase 7+" tone="neutral" size="sm" />}
          >
            <p className="type-body-m text-[var(--color-text-secondary)]">
              Submitted observation reports, TS-1 peer review decisions, and linked intervention logs
              appear here once Phases 7 and 10 modules are activated.
            </p>
          </Panel>
        </div>

        {/* Right Sidebar: Assigned Roles & Onboarding Status */}
        <div className="lg:col-span-4 space-y-6">
          <Panel
            title="Assigned roles"
            eyebrow="Read-only permissions"
            actions={<Lock className="h-4 w-4 text-[var(--color-text-muted)]" aria-hidden="true" />}
          >
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {roles.map((r) => (
                  <Badge key={r} text={ROLE_LABELS[r]} tone="info" size="md" />
                ))}
              </div>
              <p className="type-body-s text-[var(--color-text-secondary)]">
                Assigned roles are managed by administrators and cannot be modified here.
              </p>
              {profile.roleAccessRequest && (
                <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)] space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="type-label text-[var(--color-text-primary)]">
                      Pending role request: {ROLE_LABELS[profile.roleAccessRequest.requestedRole]}
                    </span>
                    <Badge text="Recorded Locally" tone="neutral" size="sm" />
                  </div>
                  <p className="type-body-s text-[var(--color-text-muted)]">
                    {profile.roleAccessRequest.rationale}
                  </p>
                </div>
              )}
              <Link to="/app/settings/account" className="block">
                <Button
                  variant="secondary"
                  size="sm"
                  fullWidth
                  leadingIcon={<ShieldCheck className="h-4 w-4" />}
                >
                  Request Researcher or Reviewer access
                </Button>
              </Link>
            </div>
          </Panel>

          <Panel
            title="Workspace onboarding"
            eyebrow="Setup status"
            actions={<Badge text={onboardingMeta.text} tone={onboardingMeta.tone} size="sm" />}
          >
            <div className="space-y-4">
              <p className="type-body-s text-[var(--color-text-secondary)]">
                {onboarding.status === 'completed'
                  ? 'Initial area of interest, topics, and responsible-data acknowledgements are saved locally.'
                  : 'Resume onboarding anytime to finish picking your watershed focus and privacy acknowledgements.'}
              </p>
              <Link to="/app/onboarding" className="block">
                <Button
                  variant={onboarding.status === 'completed' ? 'secondary' : 'primary'}
                  size="sm"
                  fullWidth
                  leadingIcon={<Compass className="h-4 w-4" />}
                >
                  {onboarding.status === 'completed' ? 'Review onboarding setup' : 'Resume onboarding'}
                </Button>
              </Link>
            </div>
          </Panel>
        </div>
      </div>
    </AppShell>
  );
};
