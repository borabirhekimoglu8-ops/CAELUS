/**
 * Prompt 27 (Part B.7, idea 24.9): put the ship's own 3D model on a table with WebXR.
 *
 * The model is the GLB the studio already built for the ship; it is shrunk so that its longest
 * horizontal side fits a table, and the screen says the scale (for example 1:280).
 */
import type { CaelusLocale } from '../../i18n';

/** Longest horizontal side of the model on the table, in metres. */
export const TABLE_MODEL_LENGTH_M = 0.45;

export interface TableScale {
  /** Factor applied to the model in its own units. */
  readonly factor: number;
  /** 1:N against the real ship, or null when the real length is not known. */
  readonly ratio: number | null;
}

/**
 * `modelSpan` is the model's longest horizontal side in its own units; `loaMeters` is the real
 * length overall when known. The ratio is shown only from a real length, never guessed.
 */
export function tableScale(modelSpan: number, loaMeters: number | null, target = TABLE_MODEL_LENGTH_M): TableScale {
  const span = Number.isFinite(modelSpan) && modelSpan > 0 ? modelSpan : 1;
  const factor = target / span;
  const ratio = loaMeters !== null && Number.isFinite(loaMeters) && loaMeters > 0 ? Math.round(loaMeters / target) : null;
  return { factor, ratio };
}

export type ArSupport = 'ar' | 'no_xr' | 'no_ar' | 'checking';

interface XrLike {
  isSessionSupported?: (mode: string) => Promise<boolean>;
}

export async function detectArSupport(xr: XrLike | undefined | null): Promise<Exclude<ArSupport, 'checking'>> {
  if (!xr || typeof xr.isSessionSupported !== 'function') return 'no_xr';
  try {
    return (await xr.isSessionSupported('immersive-ar')) ? 'ar' : 'no_ar';
  } catch {
    return 'no_ar';
  }
}

export interface ArTableCopy {
  readonly button: string;
  readonly buttonAria: string;
  readonly title: string;
  readonly closeAria: string;
  readonly placeOnTable: string;
  readonly exitAr: string;
  readonly tapToPlace: string;
  readonly checking: string;
  readonly noXr: string;
  readonly noAr: string;
  readonly noWebgl: string;
  readonly loadFailed: string;
  readonly scale: (ratio: number) => string;
  readonly scaleUnknown: string;
  readonly arFailed: string;
}

export const AR_TABLE_COPY: Record<CaelusLocale, ArTableCopy> = {
  tr: {
    button: 'Masada AR',
    buttonAria: 'Geminin 3B modelini artırılmış gerçeklikle masaya koy',
    title: 'Masada gemi',
    closeAria: 'Kapat',
    placeOnTable: 'Masaya yerleştir',
    exitAr: "AR'dan çık",
    tapToPlace: 'Halka masada görününce dokunun; model oraya konur.',
    checking: 'Cihazın AR desteği denetleniyor…',
    noXr: 'Bu tarayıcıda WebXR yok; model aşağıda 3B görünümde. Döndürmek için sürükleyin.',
    noAr: 'Bu cihaz artırılmış gerçekliği desteklemiyor; model aşağıda 3B görünümde.',
    noWebgl: 'Bu cihazda 3B çizim (WebGL) açılamadı.',
    loadFailed: 'Model açılamadı.',
    scale: (r) => `Ölçek yaklaşık 1:${r} (gerçek boy bilgisine göre).`,
    scaleUnknown: 'Geminin gerçek boyu bilinmediği için ölçek yazılmadı.',
    arFailed: 'AR oturumu açılamadı.',
  },
  en: {
    button: 'AR on table',
    buttonAria: "Put the ship's 3D model on a table with augmented reality",
    title: 'Ship on the table',
    closeAria: 'Close',
    placeOnTable: 'Place on table',
    exitAr: 'Exit AR',
    tapToPlace: 'When the ring appears on the table, tap; the model is placed there.',
    checking: 'Checking AR support on this device…',
    noXr: 'This browser has no WebXR; the model is shown in 3D below. Drag to turn it.',
    noAr: 'This device does not support augmented reality; the model is shown in 3D below.',
    noWebgl: '3D drawing (WebGL) could not start on this device.',
    loadFailed: 'The model could not be opened.',
    scale: (r) => `Scale about 1:${r} (from the real length).`,
    scaleUnknown: "The ship's real length is not known, so no scale is shown.",
    arFailed: 'The AR session could not start.',
  },
  el: {
    button: 'AR στο τραπέζι',
    buttonAria: 'Τοποθέτηση του 3D μοντέλου του πλοίου στο τραπέζι με επαυξημένη πραγματικότητα',
    title: 'Πλοίο στο τραπέζι',
    closeAria: 'Κλείσιμο',
    placeOnTable: 'Τοποθέτηση στο τραπέζι',
    exitAr: 'Έξοδος από AR',
    tapToPlace: 'Όταν φανεί ο δακτύλιος στο τραπέζι, πατήστε· το μοντέλο τοποθετείται εκεί.',
    checking: 'Έλεγχος υποστήριξης AR…',
    noXr: 'Δεν υπάρχει WebXR· το μοντέλο εμφανίζεται σε 3D παρακάτω. Σύρετε για περιστροφή.',
    noAr: 'Η συσκευή δεν υποστηρίζει επαυξημένη πραγματικότητα· το μοντέλο εμφανίζεται σε 3D.',
    noWebgl: 'Η τρισδιάστατη σχεδίαση (WebGL) δεν ξεκίνησε σε αυτή τη συσκευή.',
    loadFailed: 'Το μοντέλο δεν άνοιξε.',
    scale: (r) => `Κλίμακα περίπου 1:${r} (από το πραγματικό μήκος).`,
    scaleUnknown: 'Το πραγματικό μήκος δεν είναι γνωστό, οπότε δεν δείχνεται κλίμακα.',
    arFailed: 'Η συνεδρία AR δεν ξεκίνησε.',
  },
  fr: {
    button: 'AR sur table',
    buttonAria: 'Poser le modèle 3D du navire sur une table en réalité augmentée',
    title: 'Navire sur la table',
    closeAria: 'Fermer',
    placeOnTable: 'Poser sur la table',
    exitAr: "Quitter l'AR",
    tapToPlace: "Quand l'anneau apparaît sur la table, touchez ; le modèle y est posé.",
    checking: "Vérification de la prise en charge de l'AR…",
    noXr: "Ce navigateur n'a pas WebXR ; le modèle est affiché en 3D ci-dessous. Faites glisser pour le tourner.",
    noAr: "Cet appareil ne prend pas en charge la réalité augmentée ; le modèle est affiché en 3D.",
    noWebgl: "Le dessin 3D (WebGL) n'a pas pu démarrer sur cet appareil.",
    loadFailed: "Le modèle n'a pas pu être ouvert.",
    scale: (r) => `Échelle environ 1:${r} (d'après la longueur réelle).`,
    scaleUnknown: "La longueur réelle n'est pas connue ; aucune échelle n'est indiquée.",
    arFailed: "La session AR n'a pas pu démarrer.",
  },
};
