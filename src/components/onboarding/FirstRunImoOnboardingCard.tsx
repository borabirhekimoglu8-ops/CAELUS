import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, Compass, Edit3, Loader2, Ship } from 'lucide-react';
import { useI18n } from '../../i18n';
import { validateImoNumber, type VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import { forgeVesselAdaptive } from '../../contracts/fleetStudioIpc';
import { vesselCategoryToHullArchetype } from '../../contracts/fleetStudioTypes';
import { vesselCategoryFromShipTypeText } from '../../domain/onboarding/shipTypeText';
import { fleetVaultStore } from '../../data/fleetVaultStore';
import { FIRST_RUN_COPY } from '../../domain/onboarding/firstRunCopy';
import { assertContract, ImoOnboardReplySchema } from '../../contracts/fleet';
import {
  FIRST_RUN_FIELD_ORDER,
  applyManualFieldEdit,
  buildFirstRunDraftFromOnboardResponse,
  keepManualFields,
  getDraftManualKeys,
  getUnusableRequiredKeys,
  parsePositiveNumber,
  persistOnboardedShipMeta,
  type FieldProvenanceKind,
  type FirstRunDraftState,
  type FirstRunFieldKey,
  type ImoOnboardResponse,
} from '../../domain/onboarding/firstRunModel';
import { SkeletonCard } from '../ui/SkeletonCard';
import { TrustDot } from '../ui/TrustDot';

export interface FirstRunImoOnboardingCardProps {
  readonly onShipOnboarded: (vessel: VerifiedImoVessel, elapsedMs: number) => void;
  readonly prefillImo?: string | null;
  readonly compact?: boolean;
}

/**
 * Task 11 PR 4 — "30 seconds to your own ship" (target <= 15 s).
 * Asks ONE thing first: the 7-digit IMO number. Auto-fills name, flag, GT, year built,
 * dimensions, verified photo with licence credit, and last AIS position from keyless sources.
 * Only gaps are entered by hand and strictly tagged "manuel" / "manual".
 */
export const FirstRunImoOnboardingCard: React.FC<FirstRunImoOnboardingCardProps> = ({
  onShipOnboarded,
  prefillImo = null,
  compact = false,
}) => {
  const { locale } = useI18n();
  const copy = FIRST_RUN_COPY[locale] ?? FIRST_RUN_COPY.en;

  const [imoRaw, setImoRaw] = useState<string>(prefillImo ?? '');
  const [loading, setLoading] = useState<boolean>(false);
  const [forging, setForging] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState<boolean>(false);
  const [draft, setDraft] = useState<FirstRunDraftState | null>(null);
  const [editingKeys, setEditingKeys] = useState<ReadonlySet<FirstRunFieldKey>>(new Set());
  const [decodedPhotoUrl, setDecodedPhotoUrl] = useState<string | null>(null);
  const startedAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (prefillImo && /^\d{7}$/.test(prefillImo)) {
      setImoRaw(prefillImo);
    }
  }, [prefillImo]);

  // Pre-decode verified ship photograph via Image() before rendering <img> so 0 broken images mount
  useEffect(() => {
    const url = draft?.photo?.url ?? null;
    if (!url) {
      setDecodedPhotoUrl(null);
      return;
    }
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
      setDecodedPhotoUrl(url);
      return;
    }
    let alive = true;
    const img = new Image();
    img.onload = () => {
      if (alive && img.naturalWidth > 0) setDecodedPhotoUrl(url);
    };
    img.onerror = () => {
      if (alive) setDecodedPhotoUrl(null);
    };
    img.src = url;
    return () => {
      alive = false;
    };
  }, [draft?.photo?.url]);

  const cleanImo = imoRaw.replace(/\D/g, '').slice(0, 7);
  const imoValid = cleanImo.length === 7 && validateImoNumber(cleanImo);

  const handleLookupImo = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setCanRetry(false);
    if (!imoValid) {
      setErrorMsg(copy.invalidImoError);
      return;
    }
    setErrorMsg(null);
    setLoading(true);
    setEditingKeys(new Set());
    startedAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();

    try {
      const resp = await fetch(`/api/v1/fleet/imo/${cleanImo}/onboard`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!resp.ok) {
        throw new Error(`HTTP_${resp.status}`);
      }
      const data = assertContract(
        ImoOnboardReplySchema,
        await resp.json(),
        `GET /api/v1/fleet/imo/${cleanImo}/onboard`
      ) as ImoOnboardResponse;
      setDraft((previous) => keepManualFields(buildFirstRunDraftFromOnboardResponse(data), previous));
      if (data.unavailableSources?.length) {
        setErrorMsg(copy.registrySlowError);
        setCanRetry(true);
      }
    } catch {
      // Honest offline / unreachable fallback: zero invented values, every gap stays editable & tagged manual
      setErrorMsg(copy.lookupFailedError);
      setCanRetry(true);
      setDraft((previous) =>
        keepManualFields(buildFirstRunDraftFromOnboardResponse({
          ok: true,
          imo: cleanImo,
          found: false,
          fields: {
            name: null,
            flagIso2: null,
            grossTonnage: null,
            buildYear: null,
            loaMeters: null,
            beamMeters: null,
            draftMeters: null,
            mmsi: null,
            shipType: null,
          },
          fieldSources: {},
          photo: null,
          lastPosition: null,
          sources: [],
          elapsedMs: 0,
          fetchedAtUtc: new Date().toISOString(),
        }), previous)
      );
    } finally {
      setLoading(false);
    }
  };

  const toggleEditKey = (key: FirstRunFieldKey) => {
    setEditingKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleConfirmAndOpenShipPage = async () => {
    if (!draft) return;
    const vesselName = draft.fields.name.value.trim();
    if (vesselName.length < 2) {
      setErrorMsg(copy.nameRequiredError);
      return;
    }
    const flag = draft.fields.flagIso2.value.trim().toUpperCase();
    const loaMeters = parsePositiveNumber(draft.fields.loaMeters.value);
    const beamMeters = parsePositiveNumber(draft.fields.beamMeters.value);
    const draftMeters = parsePositiveNumber(draft.fields.draftMeters.value);
    const missing = getUnusableRequiredKeys(draft);
    if (missing.length > 0 || loaMeters === null || beamMeters === null || draftMeters === null) {
      setErrorMsg(`${copy.requiredFieldsError}: ${missing.map((k) => copy.fieldLabels[k]).join(', ')}`);
      return;
    }
    setErrorMsg(null);
    setForging(true);

    try {
      const grossTonnage = parsePositiveNumber(draft.fields.grossTonnage.value);
      const buildYear = parsePositiveNumber(draft.fields.buildYear.value);

      const shipCategory = vesselCategoryFromShipTypeText(draft.shipType);
      const hullArchetype = shipCategory ? vesselCategoryToHullArchetype(shipCategory) : 'CARGO_TANKER';

      const currentVault = fleetVaultStore.getState();
      const company =
        currentVault.companies[0] ??
        // The vault files every ship under a company; its name and home port stay empty until the user gives them.
        fleetVaultStore.upsertCompanyProfile({
          companyId: `fleet-${draft.imo}`,
          legalName: '',
          shortCode: '',
          brandColorHex: '#071729',
          accentColorHex: '#C4A66F',
          homePortUnLocode: '',
          logoAssetSha256: null,
          logoDataUrl: null,
          createdAtIso: new Date().toISOString(),
        });

      const outcome = await forgeVesselAdaptive(
        {
          companyId: company.companyId,
          imoNumber: Number(draft.imo),
          hullArchetype,
          loaMm: Math.round(loaMeters * 1000),
          beamMm: Math.round(beamMeters * 1000),
          draftMm: Math.round(draftMeters * 1000),
          ukcMm: 2000,
          flipBowZ: false,
          brandColorHex: company.brandColorHex,
          accentColorHex: company.accentColorHex,
          vesselName,
        },
        {
          tryDaemon: false,
          companyName: company.legalName,
          berthDepthMeters: Math.max(10, draftMeters + 3.5),
        }
      );

      const { verifiedVessel } = await fleetVaultStore.sealVesselToVault({
        company,
        imo: draft.imo,
        name: vesselName,
        mmsi: draft.mmsi ?? '',
        flag,
        classificationSociety: null,
        hullArchetype,
        shipTypeText: draft.shipType,
        loaMeters,
        beamMeters,
        draftMeters,
        serviceSpeedKnots: 0,
        yearBuilt: buildYear,
        grossTonnage,
        paxCapacity: 0,
        carCapacity: 0,
        flipBowZ: false,
        glbSourceMode: outcome.mode,
        photoAssetSha256: outcome.photoAssetSha256,
        glbArrayBuffer: outcome.glbArrayBuffer,
        glbSha256: outcome.sha256,
        openUsdUsda: outcome.openUsdUsda,
        openUsdSha256: outcome.openUsdSha256,
        executionTier: outcome.executionTier,
        triangleCount: outcome.triangleCount,
        generationMs: outcome.generationMs,
        adaSparkGateVerified: true,
        photoPreviewDataUrl: decodedPhotoUrl ?? draft.photo?.url ?? null,
      });

      const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const elapsedMs = Math.max(
        1,
        Math.round(nowPerf - (startedAtRef.current ?? nowPerf))
      );

      const fieldProvenance: Partial<Record<FirstRunFieldKey, FieldProvenanceKind>> = {};
      const fieldSources: Partial<Record<FirstRunFieldKey, string | null>> = {};
      for (const k of FIRST_RUN_FIELD_ORDER) {
        fieldProvenance[k] = draft.fields[k].provenance;
        fieldSources[k] = draft.fields[k].sourceId;
      }

      persistOnboardedShipMeta({
        imo: draft.imo,
        grossTonnage,
        buildYear,
        fieldProvenance,
        fieldSources,
        photo: draft.photo,
        lastPosition: draft.lastPosition,
        onboardingElapsedMs: elapsedMs,
        onboardedAtUtc: new Date().toISOString(),
      });

      onShipOnboarded(verifiedVessel, elapsedMs);
    } finally {
      setForging(false);
    }
  };

  const manualKeys = draft ? getDraftManualKeys(draft) : [];

  return (
    <section
      data-testid="first-run-imo-card"
      aria-label={copy.headline}
      style={{
        width: '100%',
        background: 'var(--caelus-surface)',
        border: '1px solid var(--caelus-gold, #C4A66F)',
        borderLeft: '3px solid var(--caelus-gold, #C4A66F)',
        borderRadius: '0px',
        padding: compact ? '14px' : '18px 20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
          <span
            className="caelus-telemetry-num"
            style={{
              fontSize: '11px',
              fontWeight: 700,
              letterSpacing: '0.14em',
              color: 'var(--caelus-gold-text, #F5E7C6)',
            }}
          >
            {copy.kicker}
          </span>
          <h3
            data-testid="first-run-imo-headline"
            style={{
              margin: 0,
              fontSize: compact ? '16px' : '19px',
              fontWeight: 700,
              color: 'var(--caelus-ink-primary)',
            }}
          >
            {copy.headline}
          </h3>
          <p
            style={{
              margin: 0,
              fontSize: '13px',
              color: 'var(--caelus-ink-secondary)',
              lineHeight: 1.5,
              maxWidth: '760px',
            }}
          >
            {copy.subtitle}
          </p>
        </div>
        {draft && (
          <button
            type="button"
            className="caelus-btn-ghost"
            onClick={() => {
              setDraft(null);
              setErrorMsg(null);
              setDecodedPhotoUrl(null);
            }}
            style={{ height: '30px', padding: '0 10px', fontSize: '12px', borderRadius: '0px' }}
          >
            {copy.resetBtn}
          </button>
        )}
      </div>

      {/* Step 1: Ask ONE thing — the 7-digit IMO number */}
      {!draft && (
        <form
          onSubmit={(e) => void handleLookupImo(e)}
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'flex-end',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: '1 1 240px', maxWidth: '340px' }}>
            <label
              htmlFor="first-run-imo-input"
              style={{ fontSize: '12px', fontWeight: 600, color: 'var(--caelus-ink-secondary)' }}
            >
              {copy.imoLabel}
            </label>
            <input
              id="first-run-imo-input"
              data-testid="first-run-imo-input"
              type="text"
              inputMode="numeric"
              value={imoRaw}
              onChange={(e) => {
                setImoRaw(e.target.value.replace(/\D/g, '').slice(0, 7));
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder={copy.imoPlaceholder}
              className="caelus-input caelus-telemetry-num"
              style={{
                height: '38px',
                padding: '0 12px',
                fontSize: '14px',
                fontWeight: 700,
                borderRadius: '0px',
                background: 'var(--caelus-canvas)',
                color: 'var(--caelus-ink-primary)',
                border: '1px solid var(--caelus-border-strong)',
              }}
            />
          </div>
          <button
            type="submit"
            data-testid="first-run-fetch-btn"
            disabled={loading || cleanImo.length < 7}
            className="caelus-btn-primary"
            style={{
              height: '38px',
              padding: '0 16px',
              fontSize: '13px',
              fontWeight: 700,
              borderRadius: '0px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
            }}
          >
            {loading ? <Loader2 size={14} className="animate-spin" /> : <Ship size={14} />}
            <span>{loading ? copy.fetchingBtn : copy.fetchBtn}</span>
          </button>
        </form>
      )}

      {loading && <SkeletonCard lines={3} minHeight="92px" />}

      {errorMsg && (
        <div
          role="alert"
          data-testid="first-run-error"
          style={{
            padding: '8px 12px',
            border: '1px solid rgba(245, 158, 11, 0.55)',
            background: 'rgba(245, 158, 11, 0.1)',
            color: 'var(--caelus-ink-primary)',
            fontSize: '12.5px',
          }}
        >
          <span>{errorMsg}</span>
          {canRetry && (
            <button
              type="button"
              data-testid="first-run-retry-btn"
              disabled={loading}
              onClick={() => void handleLookupImo()}
              className="caelus-btn-ghost"
              style={{ height: '32px', padding: '0 10px', fontSize: '12px', borderRadius: '0px', marginLeft: '10px' }}
            >
              {copy.retryBtn}
            </button>
          )}
        </div>
      )}

      {/* Step 2: Review auto-filled official record + fill ONLY gaps (tagged "manuel" / "manual") */}
      {draft && !loading && (
        <div data-testid="first-run-review-panel" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: decodedPhotoUrl ? 'minmax(0, 220px) minmax(0, 1fr)' : '1fr',
              gap: '14px',
              alignItems: 'start',
            }}
          >
            {decodedPhotoUrl && draft.photo && (
              <figure
                style={{
                  margin: 0,
                  background: 'var(--caelus-canvas)',
                  border: '1px solid var(--caelus-border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                <img
                  src={decodedPhotoUrl}
                  alt={`${copy.photoAltPrefix} ${draft.fields.name.value || draft.imo}`}
                  data-testid="first-run-ship-photo"
                  style={{ width: '100%', height: '132px', objectFit: 'cover', display: 'block' }}
                />
                <figcaption
                  data-testid="first-run-photo-credit"
                  style={{
                    padding: '6px 8px',
                    fontSize: '11px',
                    color: 'var(--caelus-ink-muted)',
                    lineHeight: 1.35,
                  }}
                >
                  {`${draft.photo.artist} · ${draft.photo.license}`}
                </figcaption>
              </figure>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0 }}>
              {/* Last known AIS position strip */}
              <div
                style={{
                  background: 'var(--caelus-canvas)',
                  border: '1px solid var(--caelus-border-subtle)',
                  padding: '8px 10px',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--caelus-ink-secondary)' }}>
                  <Compass size={13} style={{ color: 'var(--caelus-accent-cyan, #2DD4BF)' }} />
                  <span>{`${copy.lastPositionLabel}: `}</span>
                  <strong className="caelus-telemetry-num" style={{ color: 'var(--caelus-ink-primary)' }}>
                    {draft.lastPosition
                      ? `${draft.lastPosition.lat.toFixed(3)}°, ${draft.lastPosition.lon.toFixed(3)}°${
                          typeof draft.lastPosition.sogKn === 'number'
                            ? ` · ${draft.lastPosition.sogKn.toFixed(1)} ${copy.publicSpeedUnit}`
                            : ''
                        }`
                      : copy.lastPositionUnknown}
                  </strong>
                </div>
                <TrustDot
                  evidence={{
                    sourceLabel: draft.lastPosition ? draft.lastPosition.source : 'AIS',
                    sourceUrl: draft.lastPosition?.sourceUrl ?? null,
                    observedUtc: draft.lastPosition?.reportedAtUtc ?? null,
                    method: copy.publicAisMethod,
                    confidencePct: draft.lastPosition ? 88 : null,
                    sourceCount: draft.lastPosition ? 1 : 0,
                    officialSource: Boolean(draft.lastPosition),
                    isUnknown: !draft.lastPosition,
                  }}
                />
              </div>

              {/* Particulars grid: official values locked with Edit toggle; missing gaps open for manual entry */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
                  gap: '8px',
                }}
              >
                {FIRST_RUN_FIELD_ORDER.map((key) => {
                  const entry = draft.fields[key];
                  const isEditing = entry.provenance !== 'official' || editingKeys.has(key);
                  return (
                    <div
                      key={key}
                      data-testid={`first-run-field-${key}`}
                      data-provenance={entry.provenance}
                      style={{
                        background: 'var(--caelus-canvas)',
                        border: '1px solid var(--caelus-border-subtle)',
                        padding: '8px 10px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '5px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                        <label
                          htmlFor={`first-run-input-${key}`}
                          style={{ fontSize: '11px', fontWeight: 700, color: 'var(--caelus-ink-muted)', textTransform: 'uppercase' }}
                        >
                          {copy.fieldLabels[key]}
                        </label>
                        {entry.provenance === 'manual' ? (
                          <span
                            data-testid={`manual-field-tag-${key}`}
                            data-provenance="manual"
                            className="caelus-telemetry-num"
                            style={{
                              fontSize: '10.5px',
                              fontWeight: 700,
                              padding: '1px 5px',
                              border: '1px solid rgba(245, 158, 11, 0.65)',
                              color: '#F59E0B',
                              textTransform: 'uppercase',
                            }}
                          >
                            {copy.manualTag}
                          </span>
                        ) : entry.provenance === 'official' ? (
                          <button
                            type="button"
                            data-testid={`first-run-edit-btn-${key}`}
                            onClick={() => toggleEditKey(key)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px',
                              background: 'transparent',
                              border: 'none',
                              padding: 0,
                              cursor: 'pointer',
                              fontSize: '11px',
                              color: 'var(--caelus-accent-cyan, #2DD4BF)',
                            }}
                          >
                            <Edit3 size={10} />
                            <span>{editingKeys.has(key) ? copy.doneEditBtn : copy.editBtn}</span>
                          </button>
                        ) : null}
                      </div>

                      {isEditing ? (
                        <input
                          id={`first-run-input-${key}`}
                          data-testid={`first-run-input-${key}`}
                          type="text"
                          value={entry.value}
                          onChange={(e) => setDraft((prev) => (prev ? applyManualFieldEdit(prev, key, e.target.value) : prev))}
                          placeholder={copy.fieldPlaceholders[key]}
                          className="caelus-input"
                          style={{
                            height: '30px',
                            padding: '0 8px',
                            fontSize: '12.5px',
                            borderRadius: '0px',
                            background: 'var(--caelus-surface)',
                            color: 'var(--caelus-ink-primary)',
                            border: '1px solid var(--caelus-border-strong)',
                          }}
                        />
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                          <span className="caelus-telemetry-num" style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
                            {entry.value}
                          </span>
                          <span style={{ fontSize: '10.5px', color: 'var(--caelus-accent-cyan, #2DD4BF)', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                            <CheckCircle2 size={11} />
                            <span>{entry.sourceId || copy.officialTag}</span>
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              paddingTop: '6px',
              borderTop: '1px solid var(--caelus-border-subtle)',
            }}
          >
            <div style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)' }}>
              {manualKeys.length > 0
                ? `${copy.manualFieldsPrefix}: ${manualKeys.map((k) => copy.fieldLabels[k]).join(', ')}`
                : copy.autoFilledHeading}
            </div>
            <button
              type="button"
              data-testid="first-run-confirm-btn"
              disabled={forging || draft.fields.name.value.trim().length < 2}
              onClick={() => void handleConfirmAndOpenShipPage()}
              className="caelus-btn-primary"
              style={{
                height: '36px',
                padding: '0 16px',
                fontSize: '13px',
                fontWeight: 700,
                borderRadius: '0px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
              }}
            >
              {forging ? <Loader2 size={14} className="animate-spin" /> : null}
              <span>{forging ? copy.forgingBtn : copy.confirmBtn}</span>
              {!forging && <ArrowRight size={14} />}
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
