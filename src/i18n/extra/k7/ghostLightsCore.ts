/**
 * Synchronous 4-core-language (`tr`, `en`, `el`, `fr`) copy for Phase 10 (`GhostLightPanel`).
 * Preserves existing TR/EN/EL/FR wording verbatim with zero accusatory terms.
 */
import type { CaelusLocale } from '../../index';
import { GHOST_LIGHT_LABEL } from '../../../world/data/ghostLights';
import type { GhostLightUiCopy } from './types';

export const GHOST_LIGHT_CORE_COPY: Readonly<Record<CaelusLocale, GhostLightUiCopy>> = {
  tr: {
    objectLabel: GHOST_LIGHT_LABEL.tr,
    heading: 'Sentinel-1 radar görüntüsü — denizde parlak cisim',
    notLiveNote: 'Canlı takip değildir — uydu geçiş anındaki tekil radar görüntüsüdür.',
    coastalMaskNote:
      'Kıyı uyarısı: Natural Earth 10m kara maskesi küçük adaları ve sanayi iskelelerini kaçırabildiği için kıyıya yakın tespitler yanlış alarm olabilir; açık deniz tespitleri daha temizdir.',
    notMeasured: 'ölçülmedi',
    checkingPass: 'Sentinel-1 görüntüsü kontrol ediliyor…',
    noImage: 'Bu alan için güncel Sentinel-1 radar görüntüsü yok. Görüntü olmadan cisim gösterilmez.',
    unavailable: 'Sentinel-1 radar paketi şu an okunamadı. Görüntü alınmadan cisim gösterilmez.',
    aisUnmatched: 'geçiş anında AIS eşleşmesi bulunmayan cisimler',
    aisNotRun: 'geçiş anı AIS eşlemesi yapılmadı',
    acquisitionTimeLabel: 'Görüntü çekim zamanı',
    clearSelection: 'Seçimi kapat',
    showListLabel: (count, objectLabel) => `Listede göster: ${count} ${objectLabel}`,
    reviewSummary: 'Örnek inceleme ve yanlış alarm tablosu',
    researchRunNote: (runId, utcStamp) =>
      `Ölçülen araştırma koşusu #${runId} (${utcStamp}, docs/research/sentinel1-dark-vessels.md). Görsel inceleme (artefakt 17274729804): 10m kara maskesi küçük adalar ve kıyı iskelelerinde yanlış alarmlara yol açabiliyor, açık deniz daha temiz. Sayısal yanlış alarm oranı 50 örneklik el sayımı tamamlanana kadar ölçülmedi.`,
    tableCols: ['Alan', 'Görüntü (UTC)', 'Nesne', 'AIS yakalama', 'Yanlış alarm'],
    samplePreviewTitle: (count) => `Aktif görüntüden ilk ${count} örnek:`,
    baselineAreas: {
      dover_strait: 'Dover Boğazı',
      marmara_istanbul: 'İstanbul, Marmara girişi',
      singapore_strait: 'Singapur Boğazı',
    },
  },
  en: {
    objectLabel: GHOST_LIGHT_LABEL.en,
    heading: 'Sentinel-1 radar image — bright object at sea',
    notLiveNote: 'Not live tracking — single radar image from the satellite acquisition time.',
    coastalMaskNote:
      'Coastal note: the Natural Earth 10m land mask can miss small islands and industrial piers, causing coastal false positives; offshore detections are cleaner.',
    notMeasured: 'not measured',
    checkingPass: 'Checking Sentinel-1 pass…',
    noImage: 'No Sentinel-1 radar image is available for this view. No objects are shown without an image.',
    unavailable: 'Sentinel-1 radar pack could not be read right now. No objects are shown without an image.',
    aisUnmatched: 'objects with no pass-time AIS match',
    aisNotRun: 'pass-time AIS check not run',
    acquisitionTimeLabel: 'Image acquisition time',
    clearSelection: 'Clear selection',
    showListLabel: (count, objectLabel) => `Show list: ${count} ${objectLabel}`,
    reviewSummary: 'Sample check & false-alarm rate table',
    researchRunNote: (runId, utcStamp) =>
      `Measured research run #${runId} (${utcStamp}, docs/research/sentinel1-dark-vessels.md). Visual check (artifact 17274729804): the 10m land mask misses small islands and industrial piers near coasts, while offshore detections are cleaner. Numeric precision and false-alarm rate remain unmeasured until a 50-sample hand tally.`,
    tableCols: ['Area', 'Scene (UTC)', 'Objects', 'AIS recall', 'False-alarm rate'],
    samplePreviewTitle: (count) => `First ${count} samples from active pass:`,
    baselineAreas: {
      dover_strait: 'Dover Strait',
      marmara_istanbul: 'Istanbul, Marmara entrance',
      singapore_strait: 'Singapore Strait',
    },
  },
  el: {
    objectLabel: GHOST_LIGHT_LABEL.el,
    heading: 'Εικόνα ραντάρ Sentinel-1 — φωτεινό αντικείμενο στη θάλασσα',
    notLiveNote: 'Δεν είναι ζωντανή παρακολούθηση — μεμονωμένη εικόνα ραντάρ από τη στιγμή διέλευσης του δορυφόρου.',
    coastalMaskNote:
      'Παράκτια σημείωση: η μάσκα ξηράς 10m μπορεί να παραλείπει μικρά νησιά και προβλήτες, προκαλώντας παράκτιους ψευδείς συναγερμούς· οι υπεράκτιες ανιχνεύσεις είναι καθαρότερες.',
    notMeasured: 'δεν μετρήθηκε',
    checkingPass: 'Έλεγχος διέλευσης Sentinel-1…',
    noImage: 'Δεν υπάρχει διαθέσιμη εικόνα ραντάρ Sentinel-1 για αυτή την περιοχή. Δεν εμφανίζονται αντικείμενα χωρίς εικόνα.',
    unavailable: 'Το πακέτο ραντάρ Sentinel-1 δεν ήταν δυνατό να αναγνωστεί τώρα. Δεν εμφανίζονται αντικείμενα χωρίς εικόνα.',
    aisUnmatched: 'αντικείμενα χωρίς αντιστοίχιση AIS κατά τη διέλευση',
    aisNotRun: 'δεν έγινε έλεγχος AIS κατά τη διέλευση',
    acquisitionTimeLabel: 'Ώρα λήψης εικόνας',
    clearSelection: 'Καθαρισμός',
    showListLabel: (count, objectLabel) => `Λίστα: ${count} ${objectLabel}`,
    reviewSummary: 'Έλεγχος δείγματος & πίνακας ψευδών συναγερμών',
    researchRunNote: (runId, utcStamp) =>
      `Μετρημένη εκτέλεση έρευνας #${runId} (${utcStamp}). Ο οπτικός έλεγχος (17274729804) έδειξε παράκτιους ψευδείς συναγερμούς από μικρά νησιά και προβλήτες λόγω της μάσκας 10m, ενώ υπεράκτια είναι καθαρότερα. Η αριθμητική ακρίβεια δεν έχει μετρηθεί ακόμη.`,
    tableCols: ['Περιοχή', 'Σκηνή (UTC)', 'Αντικείμενα', 'Ανάκληση AIS', 'Ψευδείς συναγερμοί'],
    samplePreviewTitle: (count) => `Πρώτα ${count} δείγματα από τη διέλευση:`,
    baselineAreas: {
      dover_strait: 'Στενό του Ντόβερ',
      marmara_istanbul: 'Κωνσταντινούπολη, είσοδος Μαρμαρά',
      singapore_strait: 'Στενό της Σιγκαπούρης',
    },
  },
  fr: {
    objectLabel: GHOST_LIGHT_LABEL.fr,
    heading: 'Image radar Sentinel-1 — objet lumineux en mer',
    notLiveNote: 'Ce n’est pas un suivi en direct — image radar ponctuelle à l’heure de passage du satellite.',
    coastalMaskNote:
      'Note côtière : le masque terrestre 10m peut manquer les petites îles et quais industriels, générant des faux positifs près des côtes ; les détections au large sont plus propres.',
    notMeasured: 'non mesuré',
    checkingPass: 'Vérification du passage Sentinel-1…',
    noImage: 'Aucune image radar Sentinel-1 disponible pour cette zone. Aucun objet n’est affiché sans image.',
    unavailable: 'Le paquet radar Sentinel-1 est indisponible pour le moment. Aucun objet n’est affiché sans image.',
    aisUnmatched: 'objets sans correspondance AIS au moment du passage',
    aisNotRun: 'vérification AIS au passage non exécutée',
    acquisitionTimeLabel: 'Heure d’acquisition de l’image',
    clearSelection: 'Fermer',
    showListLabel: (count, objectLabel) => `Liste : ${count} ${objectLabel}`,
    reviewSummary: 'Échantillon et table de fausses alarmes',
    researchRunNote: (runId, utcStamp) =>
      `Exécution de recherche mesurée #${runId} (${utcStamp}). Contrôle visuel (artefact 17274729804) : le masque terrestre 10m peut produire des faux positifs près des quais et petites îles, tandis que le large est plus propre. Le taux numérique reste non mesuré jusqu’au comptage de 50 échantillons.`,
    tableCols: ['Zone', 'Scène (UTC)', 'Objets', 'Rappel AIS', 'Fausses alarmes'],
    samplePreviewTitle: (count) => `${count} premiers échantillons du passage actif :`,
    baselineAreas: {
      dover_strait: 'Pas de Calais',
      marmara_istanbul: 'Istanbul, entrée de Marmara',
      singapore_strait: 'Détroit de Singapour',
    },
  },
};
