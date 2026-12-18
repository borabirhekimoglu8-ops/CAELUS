import { useCallback, useEffect, useState } from 'react';
import { getActiveLocale } from '../../i18n/activeLocale';
import { isTauriRuntime } from '../../platform/dataAccess';
import {
  cancelLocalModelDownload,
  formatBytes,
  getLocalModelStatus,
  localModelCardText,
  removeLocalModel,
  startLocalModelDownload,
  type LocalModelStatus,
} from '../../core/localModel';
import type { OfflineLocale } from '../../core/offlineCore';

function toOfflineLocale(code: string): OfflineLocale {
  return code === 'tr' || code === 'el' || code === 'fr' ? code : 'en';
}

/**
 * İsteğe bağlı cihaz modeli kartı (yalnız masaüstü uygulamasında görünür). İndirmeden önce
 * boyutu, bellek ihtiyacını, lisansı ve işlemci uygunluğunu gösterir.
 */
export function LocalModelCard() {
  const [status, setStatus] = useState<LocalModelStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const locale = toOfflineLocale(getActiveLocale());
  const text = localModelCardText(locale);
  const desktop = isTauriRuntime();

  const refresh = useCallback(async () => {
    setStatus(await getLocalModelStatus());
  }, []);

  useEffect(() => {
    if (desktop) void refresh();
  }, [desktop, refresh]);

  const phase = status?.download.state ?? 'idle';
  const active = phase === 'downloading' || phase === 'verifying';
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => void refresh(), 1000);
    return () => clearInterval(timer);
  }, [active, refresh]);

  if (!desktop || !status) return null;

  const run = (fn: () => Promise<unknown>) => async () => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
      await refresh();
    }
  };

  const { model, runtime, device, download } = status;
  const downloadBytes = model.approx_bytes + (runtime.bytes ?? 0);
  const percent =
    download.total_bytes && download.total_bytes > 0
      ? Math.min(100, Math.round((download.received_bytes / download.total_bytes) * 100))
      : null;
  const canDownload = runtime.published_for_platform && device.cpu_supported && !status.ready && !active;

  return (
    <section className="caelus-local-model-card" data-testid="local-model-card" aria-label={text.title}>
      <h3 className="caelus-local-model-title">{text.title}</h3>
      <p className="caelus-local-model-intro">{text.intro}</p>
      <dl className="caelus-local-model-facts">
        <dt>{model.name}</dt>
        <dd>{model.publisher}</dd>
        <dt>{text.sizeLabel}</dt>
        <dd data-testid="local-model-size">{formatBytes(downloadBytes, locale)}</dd>
        <dt>{text.ramLabel}</dt>
        <dd data-testid="local-model-ram">
          {formatBytes(model.ram_estimate_bytes, locale)} {text.ramEstimateSuffix}
        </dd>
        <dt>{text.deviceRamLabel}</dt>
        <dd>
          {device.ram_total_bytes ? formatBytes(device.ram_total_bytes, locale) : text.deviceRamUnknown}
        </dd>
        <dt>{text.licenseLabel}</dt>
        <dd>
          <a href={model.license_url} target="_blank" rel="noreferrer">
            {model.license}
          </a>
        </dd>
      </dl>
      <p className="caelus-local-model-note">{text.notInInstaller}</p>

      {!device.cpu_supported ? (
        <p className="caelus-local-model-warn" data-testid="local-model-cpu">
          {text.cpuUnsupported(device.cpu_requirement)}
        </p>
      ) : null}
      {!runtime.published_for_platform ? (
        <p className="caelus-local-model-warn" data-testid="local-model-unpublished">
          {text.notPublished}
        </p>
      ) : null}

      {active ? (
        <p data-testid="local-model-progress">
          {phase === 'verifying'
            ? text.verifying
            : `${download.part === 'runtime' ? text.partRuntime : text.partModel}: ${formatBytes(
                download.received_bytes,
                locale
              )}${percent === null ? '' : locale === 'tr' ? ` (%${percent})` : ` (${percent}%)`}`}
        </p>
      ) : null}
      {phase === 'error' && download.error ? (
        <p className="caelus-local-model-warn">{text.failed(download.error)}</p>
      ) : null}
      {phase === 'cancelled' ? <p>{text.cancelled}</p> : null}
      {status.ready ? <p data-testid="local-model-ready">{text.ready}</p> : null}

      <div className="caelus-local-model-actions">
        {canDownload ? (
          <button
            type="button"
            data-testid="local-model-download"
            disabled={busy}
            onClick={run(() => startLocalModelDownload())}
          >
            {text.downloadButton}
          </button>
        ) : null}
        {active ? (
          <button type="button" disabled={busy} onClick={run(() => cancelLocalModelDownload())}>
            {text.cancelButton}
          </button>
        ) : null}
        {(model.installed || runtime.installed) && !active ? (
          <button type="button" disabled={busy} onClick={run(() => removeLocalModel())}>
            {text.removeButton}
          </button>
        ) : null}
      </div>
    </section>
  );
}
