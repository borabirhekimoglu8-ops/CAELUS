/**
 * Prompt 27 (Part A.4): NASA Black Marble (VIIRS) night city lights layer specification & 4-locale copy.
 * Only displayed on the night lighting mode (`bridgeLighting === 'night' && !blueprintCadMode`).
 */
import type { CaelusLocale } from '../../i18n';
import type { BridgeLightingMode } from '../../theme/ecdisPalettes';

export const NIGHT_LIGHTS_SOURCE_ID = 'caelus-night-city-lights';
export const NIGHT_LIGHTS_LAYER_ID = 'caelus-night-city-lights-layer';
export const NIGHT_LIGHTS_TILE_TEMPLATE = '/api/v1/sea-layers/night-lights/{z}/{y}/{x}';
export const NIGHT_LIGHTS_MAX_ZOOM = 8;
export const NIGHT_LIGHTS_DEFAULT_OPACITY = 0.65;
export const NIGHT_LIGHTS_ATTRIBUTION_URL = 'https://earthdata.nasa.gov/eosdis/science-system-description/eosdis-components/gibs';

export interface NightCityLightsVisibilityInput {
  readonly flagEnabled: boolean;
  readonly bridgeLighting: BridgeLightingMode;
  readonly blueprintCadMode: boolean;
  readonly userEnabled: boolean;
}

/** True ONLY when the flag is on, map is in night lighting mode, not CAD, and user has not turned it off. */
export function shouldRenderNightCityLightsLayer(input: NightCityLightsVisibilityInput): boolean {
  return (
    input.flagEnabled &&
    input.bridgeLighting === 'night' &&
    !input.blueprintCadMode &&
    input.userEnabled
  );
}

/** True when the map is eligible to show the Night City Lights control/attribution badge (night lighting only). */
export function isNightCityLightsEligible(
  flagEnabled: boolean,
  bridgeLighting: BridgeLightingMode,
  blueprintCadMode: boolean
): boolean {
  return flagEnabled && bridgeLighting === 'night' && !blueprintCadMode;
}

export interface NightLightsCopy {
  readonly layerTitle: string;
  readonly toggleOnLabel: string;
  readonly toggleOffLabel: string;
  readonly toggleAria: string;
  readonly attributionShort: string;
  readonly attributionFull: string;
  readonly licenceLabel: string;
}

export const NIGHT_LIGHTS_COPY: Record<CaelusLocale, NightLightsCopy> = {
  tr: {
    layerTitle: 'Gece şehir ışıkları',
    toggleOnLabel: 'Açık',
    toggleOffLabel: 'Kapalı',
    toggleAria: 'NASA Black Marble gece şehir ışıkları katmanını aç veya kapat',
    attributionShort: 'NASA GIBS (ESDIS) · VIIRS Black Marble',
    attributionFull:
      'NASA Global Imagery Browse Services (GIBS / ESDIS) tarafından sağlanan VIIRS Black Marble görüntüsü kullanılmaktadır.',
    licenceLabel: 'Kamu malı (ABD)',
  },
  en: {
    layerTitle: 'Night city lights',
    toggleOnLabel: 'On',
    toggleOffLabel: 'Off',
    toggleAria: 'Toggle NASA Black Marble night city lights layer',
    attributionShort: 'NASA GIBS (ESDIS) · VIIRS Black Marble',
    attributionFull:
      "We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).",
    licenceLabel: 'Public domain (US Gov)',
  },
  el: {
    layerTitle: 'Νυχτερινά φώτα πόλεων',
    toggleOnLabel: 'Ενεργό',
    toggleOffLabel: 'Ανενεργό',
    toggleAria: 'Ενεργοποίηση ή απενεργοποίηση νυχτερινών φώτων NASA Black Marble',
    attributionShort: 'NASA GIBS (ESDIS) · VIIRS Black Marble',
    attributionFull:
      'Χρήση δορυφορικών εικόνων από τις υπηρεσίες NASA Global Imagery Browse Services (GIBS / ESDIS) — VIIRS Black Marble.',
    licenceLabel: 'Δημόσιος τομέας (ΗΠΑ)',
  },
  fr: {
    layerTitle: 'Lumières nocturnes',
    toggleOnLabel: 'Actif',
    toggleOffLabel: 'Inactif',
    toggleAria: 'Activer ou désactiver la couche NASA Black Marble des lumières nocturnes',
    attributionShort: 'NASA GIBS (ESDIS) · VIIRS Black Marble',
    attributionFull:
      'Imagerie fournie par NASA Global Imagery Browse Services (GIBS / ESDIS) — VIIRS Black Marble.',
    licenceLabel: 'Domaine public (É.-U.)',
  },
};
