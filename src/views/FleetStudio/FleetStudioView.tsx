import {
  loadVesselOtherSidePhoto,
  loadVesselPhoto,
  saveVesselOtherSidePhoto,
  saveVesselPhoto,
} from '../../core/vesselPhotoStore';
import type { VesselModelEngine } from '../../three/uploadedPhotoModel';
import type { TwinPartProvenance } from '../../naval/twin/twinBuilder';
import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ship,
  Upload,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Box,
  ShieldCheck,
  Loader2,
} from 'lucide-react';
import {
  buildOpenUsdVesselPackage,
  evaluateFormalVesselSafetyGate,
  forgeVesselAdaptive,
  ingestCustomCadGlb,
  triggerBinaryFileDownload,
  verifyAdaSparkViaCarbonDaemon,
  withNeuralPhotoMesh,
  type AdaptiveForgeOutcome,
  type CarbonSparkGateVerdict,
  type ExecutionTier,
  type HullArchetype,
} from '../../contracts/fleetStudioIpc';
import {
  fleetVaultStore,
  normalizeCompanyId,
  sealedRecordToVerifiedImoVessel,
  useFleetVaultStore,
  type SealedFleetVesselRecord,
} from '../../data/fleetVaultStore';
import {
  validateImoNumber,
  type ClassificationSocietyId,
  type VerifiedImoVessel,
} from '../../data/imoVesselsRegistry';
import { getPortByUnlocode } from '../../data/portsRegistry';
import { useI18n, localizeImoStageLabel, type CaelusLocale } from '../../i18n';
import { CompanyWorkspace, type ActiveCompanyContext } from './CompanyWorkspace';
import { FleetRegistry, loadRegistryShipSelection, type RegistryShipSelection } from './FleetRegistry';
import { CompanyApiError, companyApi, type ApiShip } from '../../data/companyApi';
import { roleAtLeast } from '../../domain/company/shipFields';
import { StageCard, StagePlan, type StageStatus } from './StageCard';
import { VesselPassport } from './VesselPassport';
import { mergeStudioFleet, useCompanyFleetShips, useStudioFleetRoster } from './studioFleet';

const FleetStudio3DRoomLazy = lazy(() =>
  import('./FleetStudio3DRoom').then((m) => ({ default: m.FleetStudio3DRoom }))
);
import { PortEntryPanel } from '../PortEntry/PortEntryPanel';
import { buildVoyageEtaUrl, fetchVoyageEta, type TwinSeaContext } from '../../data/voyageClient';
import {
  type ImoHarvestAndForgeResponse,
  type ImoHarvestStage,
} from '../../services/liveMaritimeFeeds';
import { CAELUS_DAEMON_ORIGIN, resolveDaemonAuthHeaders } from '../../core/daemonBridgeClient';
import { carbonDaemonStore } from '../../modules/carbonDaemonStore';
import { packOpenUsdUsdzPackage } from '../../contracts/fleetStudioIpc';
import { saveImoVesselGlbToVault } from '../../three/glbVault';
import {
  downloadAndValidateServerShip3dGlb,
  enqueueShip3dJob,
  fetchBestShip3dModel,
  formatShip3dTimestampUtc,
  type StudioShip3dProvenanceState,
} from '../../data/ship3dQueueClient';
import {
  CanonicalShipPageCard,
  type CanonicalShipSummary,
} from '../../components/objects/CanonicalShipPageCard';
import { loadOnboardedShipMeta } from '../../domain/onboarding/firstRunModel';
import type { CoreScreenContextPayload } from '../../components/ui/AskCoreContextButton';
import { LivingMaritimeCover } from '../../components/ocean/LivingMaritimeCover';

interface OfficialImoIdentity {
  imo: number;
  found: boolean;
  name: string | null;
  mmsi: number | null;
  flagIso2: string | null;
  builder: string | null;
  buildYear: number | null;
  loaMm: number | null;
  beamMm: number | null;
  draftMm: number | null;
  shipClass?: string | null;
  sources: Array<{ id: string; url: string }>;
}

const PORT_ENTRY_TITLE: Record<string, string> = {
  tr: 'Liman girişi: izin ve sertifikalar',
  en: 'Port entry: permits and certificates',
  el: 'Είσοδος σε λιμάνι: άδειες και πιστοποιητικά',
  fr: "Entrée au port : autorisations et certificats",
};

const STAGE_COPY: Record<string, { engineGenerative: string; generating: string; generativeNote: string; generativeFallback: string; fallbackReasons: Record<string, string>; provGenerated: string; engineDepth: string; aiDownload: string; photoAngle: string; quarterBow: string; quarterStern: string; outlineWarn: string; engineLabel: string; engineTwin: string; enginePhoto: string; provOfficial: string; provManual: string; provUnknown: string; provMeasured: string; provRule: string; otherWays: string; otherWaysHint: string; parts: Record<string, string>; t1: string; t2: string; t3: string; t4: string; modelReady: string; modelHint: string; modelling: string; modelFailed: string; otherSide: string; otherSideHint: string; noVesselInPhoto: string; photoUnreadable: string; noVessel: string; chipOfficial: string; chipPhoto: string; chipPhotoSaved: string; planLabel: string }> = {
  tr: { engineGenerative: 'Yapay zekâ (TRELLIS.2)', generating: 'Gemi, CAELUS GPU sunucusunda TRELLIS.2 ile her yönüyle üretiliyor, 1-2 dakika sürer...', generativeNote: 'Fotoğraftan kesilen gemi görüntüsü yalnızca bu model için CAELUS’un kendi GPU sunucusuna (Modal) gönderilir. Görmediği yüzleri yapay zekâ tahmin eder; boy ve en girilen ölçülerden gelir.', generativeFallback: 'Yapay zekâ modeli şu an üretilemedi, derinlik ikizi gösteriliyor: {why}', fallbackReasons: { GENERATIVE_NOT_CONFIGURED: 'GPU sunucusu henüz kurulmadı', GENERATIVE_DAILY_LIMIT: 'bugünkü ücretsiz model sınırı doldu', GENERATIVE_UNAVAILABLE: 'GPU sunucusuna ulaşılamadı', GENERATIVE_TIMEOUT: 'GPU sunucusu zamanında yanıt vermedi', GENERATIVE_FAILED: 'GPU sunucusu bu fotoğrafı modelleyemedi', GENERATIVE_SHAPE_MISMATCH: 'üretilen modelin yan silüeti fotoğraftaki gemiye uymadı' }, provGenerated: 'Yapay zekâ üretti', engineDepth: 'Derinlik ikizi', aiDownload: 'Yapay zekâ modelleri ilk kullanımda bir kez indiriliyor, sonra cihazda saklanıyor...', photoAngle: 'Fotoğraf {deg}° açıyla, {q} omuzluktan çekilmiş; model yan görünüşe düzeltildi.', quarterBow: 'baş', quarterStern: 'kıç', outlineWarn: 'Bu fotoğrafta gövde suyla karışıyor; gövde şekli kesin değil. Gemiyi daha yandan gösteren bir fotoğraf daha iyi sonuç verir.', engineLabel: "Model türü", engineTwin: "Dijital ikiz", enginePhoto: "Fotoğraf kaplama", provOfficial: "Resmi kayıt", provManual: "Elle girildi", provUnknown: "bilinmiyor", provMeasured: "Fotoğraftan ölçüldü", provRule: "Kurala göre tahmin", otherWays: "Diğer yollar", otherWaysHint: "Eski 3B motorları açıkça seçilmedikçe kendiliğinden başlamaz ve indirme yapmaz.", parts: { hull: "Gövde", superstructure: "Üst yapı", funnel: "Baca", masts: "Direkler", windows: "Pencereler", lifeboats: "Filikalar", containers: "Konteynerler", radar: "Radar", heights: "Yükseklikler", livery: "Boya ve logo", railings: "Korkuluklar", camera: "Çekim açısı" }, otherSide: "Geminin öbür yüzü (isteğe bağlı)", otherSideHint: "Eklerseniz modelin öbür yüzü bu fotoğrafla kaplanır, yazılar doğru okunur.", noVesselInPhoto: "Fotoğrafta gemi seçilemedi. Gemiyi yandan ve tam gösteren bir fotoğraf yükleyin.", photoUnreadable: "Fotoğraf okunamadı. JPG, PNG veya WebP yükleyin.", modelling: "Fotoğraf bu cihazda 3B modele çevriliyor, birkaç saniye sürer...", modelFailed: "Fotoğraf modellenemedi, parametrik gövde gösteriliyor", t1: 'Şirket', t2: 'Gemi (IMO)', t3: 'Fotoğraf', t4: 'Model', modelReady: '3B model hazır', modelHint: 'IMO, ölçü ve fotoğraf tamamlanınca "Diğer yollar" altından bir motor seçin veya "IMO ile 3B Üret" ile modelleyin.', noVessel: "Gemi seçilmedi", chipOfficial: "Resmi kayıt", chipPhoto: "Fotoğraf elle yüklendi", chipPhotoSaved: "Fotoğraf elle yüklendi, kayıtlı", planLabel: "Gemi hazırlama adımları" },
  en: { engineGenerative: 'AI (TRELLIS.2)', generating: 'Generating the whole ship with TRELLIS.2 on the CAELUS GPU server, 1-2 minutes...', generativeNote: 'Only the ship cut out of your photo is sent to CAELUS’s own GPU server (Modal), for this model only. Sides the photo does not show are the AI’s estimate; length and beam use the entered particulars.', generativeFallback: 'The AI model could not be made right now, showing the depth twin: {why}', fallbackReasons: { GENERATIVE_NOT_CONFIGURED: 'the GPU server is not set up yet', GENERATIVE_DAILY_LIMIT: 'today’s free model limit is used up', GENERATIVE_UNAVAILABLE: 'the GPU server could not be reached', GENERATIVE_TIMEOUT: 'the GPU server did not answer in time', GENERATIVE_FAILED: 'the GPU server could not model this photo', GENERATIVE_SHAPE_MISMATCH: 'the generated model’s side outline did not match the ship in the photo' }, provGenerated: 'AI-generated', engineDepth: 'Depth twin', aiDownload: 'Downloading the AI models once, then they stay on this device...', photoAngle: 'Photo taken {deg}° off the beam from the {q} quarter; the model was corrected to a true side view.', quarterBow: 'bow', quarterStern: 'stern', outlineWarn: 'The hull merges with the water in this photo, so its shape is uncertain. A photo taken more from the side gives a better model.', engineLabel: "Model type", engineTwin: "Digital twin", enginePhoto: "Photo wrap", provOfficial: "Official record", provManual: "Entered by hand", provUnknown: "unknown", provMeasured: "Measured in the photo", provRule: "Estimated by rule", otherWays: "Other ways", otherWaysHint: "Legacy 3D engines never auto-start or download anything until explicitly selected.", parts: { hull: "Hull", superstructure: "Superstructure", funnel: "Funnel", masts: "Masts", windows: "Windows", lifeboats: "Lifeboats", containers: "Containers", radar: "Radar", heights: "Heights", livery: "Livery", railings: "Railings", camera: "Camera angle" }, otherSide: "Other side of the ship (optional)", otherSideHint: "Adds the far side from this photo, so names on the hull read correctly.", noVesselInPhoto: "No ship could be picked out in the photo. Upload a photo showing the whole ship from the side.", photoUnreadable: "The photo could not be read. Upload a JPG, PNG or WebP.", modelling: "Turning your photo into a 3D model on this device, a few seconds...", modelFailed: "Photo could not be modelled, showing the parametric hull", t1: 'Company', t2: 'Vessel (IMO)', t3: 'Photo', t4: 'Model', modelReady: '3D model ready', modelHint: 'Once IMO, particulars and photo are set, select an engine under "Other ways" or use "Forge 3D from IMO".', noVessel: "No vessel yet", chipOfficial: "Official record", chipPhoto: "Photo uploaded by you", chipPhotoSaved: "Photo uploaded and saved", planLabel: "Vessel preparation steps" },
  el: { engineGenerative: 'AI (TRELLIS.2)', generating: 'Το πλοίο δημιουργείται ολόκληρο με TRELLIS.2 στον GPU διακομιστή της CAELUS, 1-2 λεπτά...', generativeNote: 'Μόνο το πλοίο που αποκόπηκε από τη φωτογραφία στέλνεται στον GPU διακομιστή της CAELUS (Modal), μόνο για αυτό το μοντέλο. Τις πλευρές που δεν φαίνονται τις εκτιμά η AI.', generativeFallback: 'Το μοντέλο AI δεν δημιουργήθηκε τώρα, εμφανίζεται το δίδυμο βάθους: {why}', fallbackReasons: { GENERATIVE_NOT_CONFIGURED: 'ο GPU διακομιστής δεν έχει ρυθμιστεί ακόμη', GENERATIVE_DAILY_LIMIT: 'εξαντλήθηκε το σημερινό δωρεάν όριο', GENERATIVE_UNAVAILABLE: 'ο GPU διακομιστής δεν είναι προσβάσιμος', GENERATIVE_TIMEOUT: 'ο GPU διακομιστής δεν απάντησε εγκαίρως', GENERATIVE_FAILED: 'ο GPU διακομιστής δεν μοντελοποίησε τη φωτογραφία', GENERATIVE_SHAPE_MISMATCH: 'το πλάγιο περίγραμμα του μοντέλου δεν ταίριαξε με το πλοίο της φωτογραφίας' }, provGenerated: 'Δημιουργία AI', engineDepth: 'Δίδυμο βάθους', aiDownload: 'Τα μοντέλα AI κατεβαίνουν μία φορά και μένουν στη συσκευή...', photoAngle: 'Η φωτογραφία λήφθηκε {deg}° από την εγκάρσια, από την {q}· το μοντέλο διορθώθηκε σε πλάγια όψη.', quarterBow: 'πλώρη', quarterStern: 'πρύμνη', outlineWarn: 'Η γάστρα μπερδεύεται με το νερό σε αυτή τη φωτογραφία, το σχήμα της δεν είναι βέβαιο. Μια πιο πλάγια φωτογραφία δίνει καλύτερο μοντέλο.', engineLabel: "Τύπος μοντέλου", engineTwin: "Ψηφιακό δίδυμο", enginePhoto: "Επένδυση φωτογραφίας", provOfficial: "Επίσημο αρχείο", provManual: "Με το χέρι", provUnknown: "άγνωστο", provMeasured: "Μετρημένο στη φωτογραφία", provRule: "Εκτίμηση με κανόνα", otherWays: "Άλλοι τρόποι", otherWaysHint: "Οι παλαιές μηχανές 3D δεν ξεκινούν ούτε κατεβάζουν τίποτα χωρίς ρητή επιλογή.", parts: { hull: "Γάστρα", superstructure: "Υπερκατασκευή", funnel: "Φουγάρο", masts: "Ιστοί", windows: "Παράθυρα", lifeboats: "Σωσίβιες λέμβοι", containers: "Εμπορευματοκιβώτια", radar: "Ραντάρ", heights: "Ύψη", livery: "Χρώματα και λογότυπο", railings: "Κιγκλιδώματα", camera: "Γωνία λήψης" }, otherSide: "Η άλλη πλευρά του πλοίου (προαιρετικά)", otherSideHint: "Η άλλη πλευρά του μοντέλου παίρνει αυτή τη φωτογραφία, τα ονόματα διαβάζονται σωστά.", noVesselInPhoto: "Δεν εντοπίστηκε πλοίο στη φωτογραφία. Ανεβάστε πλάγια φωτογραφία ολόκληρου του πλοίου.", photoUnreadable: "Η φωτογραφία δεν διαβάστηκε. Ανεβάστε JPG, PNG ή WebP.", modelling: "Η φωτογραφία γίνεται 3D σε αυτή τη συσκευή, λίγα δευτερόλεπτα...", modelFailed: "Η φωτογραφία δεν μοντελοποιήθηκε, εμφανίζεται παραμετρικό σκάφος", t1: 'Εταιρεία', t2: 'Πλοίο (IMO)', t3: 'Φωτογραφία', t4: 'Μοντέλο', modelReady: 'Το 3D μοντέλο είναι έτοιμο', modelHint: 'Όταν ολοκληρωθούν IMO και φωτογραφία, επιλέξτε μηχανή στους «Άλλους τρόπους» ή δημιουργήστε το 3D.', noVessel: "Δεν έχει επιλεγεί πλοίο", chipOfficial: "Επίσημο αρχείο", chipPhoto: "Φωτογραφία από εσάς", chipPhotoSaved: "Φωτογραφία αποθηκεύτηκε", planLabel: "Βήματα προετοιμασίας πλοίου" },
  fr: { engineGenerative: 'IA (TRELLIS.2)', generating: 'Le navire entier est généré par TRELLIS.2 sur le serveur GPU de CAELUS, 1 à 2 minutes...', generativeNote: 'Seul le navire découpé dans votre photo est envoyé au serveur GPU de CAELUS (Modal), pour ce modèle uniquement. Les côtés invisibles sont estimés par l’IA.', generativeFallback: 'Le modèle IA n’a pas pu être créé, jumeau de profondeur affiché : {why}', fallbackReasons: { GENERATIVE_NOT_CONFIGURED: 'le serveur GPU n’est pas encore installé', GENERATIVE_DAILY_LIMIT: 'la limite gratuite du jour est atteinte', GENERATIVE_UNAVAILABLE: 'le serveur GPU est injoignable', GENERATIVE_TIMEOUT: 'le serveur GPU n’a pas répondu à temps', GENERATIVE_FAILED: 'le serveur GPU n’a pas pu modéliser cette photo', GENERATIVE_SHAPE_MISMATCH: 'le profil du modèle généré ne correspondait pas au navire de la photo' }, provGenerated: 'Généré par IA', engineDepth: 'Jumeau de profondeur', aiDownload: 'Téléchargement unique des modèles d’IA, ensuite conservés sur l’appareil...', photoAngle: 'Photo prise à {deg}° du travers, côté {q} ; le modèle a été redressé en vue de profil.', quarterBow: 'avant', quarterStern: 'arrière', outlineWarn: 'La coque se confond avec l’eau sur cette photo, sa forme est incertaine. Une photo plus de profil donne un meilleur modèle.', engineLabel: "Type de modèle", engineTwin: "Jumeau numérique", enginePhoto: "Habillage photo", provOfficial: "Registre officiel", provManual: "Saisi à la main", provUnknown: "inconnu", provMeasured: "Mesuré sur la photo", provRule: "Estimé par règle", otherWays: "Autres moyens", otherWaysHint: "Les anciens moteurs 3D ne démarrent ni ne téléchargent rien sans sélection explicite.", parts: { hull: "Coque", superstructure: "Superstructure", funnel: "Cheminée", masts: "Mâts", windows: "Fenêtres", lifeboats: "Canots de sauvetage", containers: "Conteneurs", radar: "Radar", heights: "Hauteurs", livery: "Livrée", railings: "Garde-corps", camera: "Angle de prise de vue" }, otherSide: "Autre côté du navire (facultatif)", otherSideHint: "Habille l’autre flanc avec cette photo, les noms se lisent correctement.", noVesselInPhoto: "Aucun navire détecté sur la photo. Importez une photo du navire entier, de profil.", photoUnreadable: "La photo est illisible. Importez un JPG, PNG ou WebP.", modelling: "Votre photo devient un modèle 3D sur cet appareil, quelques secondes...", modelFailed: "Photo non modélisée, coque paramétrique affichée", t1: 'Compagnie', t2: 'Navire (IMO)', t3: 'Photo', t4: 'Modèle', modelReady: 'Modèle 3D prêt', modelHint: "Une fois l'IMO et la photo prêts, choisissez un moteur sous « Autres moyens » ou lancez « Forger 3D depuis l'IMO ».", noVessel: "Aucun navire", chipOfficial: "Registre officiel", chipPhoto: "Photo téléversée par vous", chipPhotoSaved: "Photo téléversée et enregistrée", planLabel: "Étapes de préparation du navire" },
};

const IMO_HARVESTER_COPY: Record<
  CaelusLocale,
  {
    heading: string;
    placeholder: string;
    searchBtn: string;
    searchingBtn: string;
    photoUrlPlaceholder: string;
    stage1: string;
    stage2: string;
    stage3: string;
    stage4: string;
    wafHint: string;
    invalidImoErr: string;
    ed25519Ok: string;
    identityTitle: string;
    identityNone: string;
    photoSaved: string;
    needPhoto: string;
    forgeBtn: string;
  }
> = {
  tr: {
    heading: 'IMO Gir, Resmi Bilgi Eşlensin, Fotoğrafı Yükle & 3B (.GLB / .USDA / .USDZ) Üret',
    placeholder: '7 haneli IMO (örn. 9074729)',
    searchBtn: 'IMO Tara & Üret',
    searchingBtn: 'Üretiliyor...',
    photoUrlPlaceholder: 'İsteğe bağlı gemi fotoğraf URL (WAF/CAPTCHA yedek)',
    stage1: '1) Ada SPARK + Lean 4 IMO Doğrulama',
    stage2: '2) Çok Kaynaklı Güncel Fotoğraf Tarama',
    stage3: '3) Anti-Junk & SHA-256',
    stage4: '4) Su Geçirmez .GLB + OpenUSD (.USDA/.USDZ) Üretimi',
    wafHint: 'Dış kaynak WAF/CAPTCHA engelinde fotoğraf sürükleyip bırakabilir veya URL girebilirsiniz.',
    invalidImoErr: 'Geçersiz 7 haneli IMO numarası (Ada SPARK Modulo-10 reddetti).',
    ed25519Ok: 'Ed25519 Doğrulandı · 64B Hizalı .USDZ',
    identityTitle: 'Resmi kayıt',
    identityNone: "Bu IMO için açık resmi kayıt bulunamadı. Bilgileri elle girin.",
    photoSaved: 'Fotoğraf bu IMO için kaydedildi.',
    needPhoto: "Önce geminin fotoğrafını yükleyin.",
    forgeBtn: "IMO ile 3B Üret",
  },
  en: {
    heading: 'Enter IMO, Match Official Details, Upload Photo & Forge 3D (.GLB / .USDA / .USDZ)',
    placeholder: '7-digit IMO (e.g. 9074729)',
    searchBtn: 'Harvest & Forge',
    searchingBtn: 'Forging...',
    photoUrlPlaceholder: 'Optional vessel photo URL (WAF/CAPTCHA fallback)',
    stage1: '1) Ada SPARK + Lean 4 IMO Verification',
    stage2: '2) Multi-Source Vessel Photo Scan',
    stage3: '3) Anti-Junk & SHA-256 Seal',
    stage4: '4) Watertight .GLB + OpenUSD (.USDA/.USDZ) Forge',
    wafHint: 'If external source returns WAF/CAPTCHA, drag-drop a vessel photo or paste a URL.',
    invalidImoErr: 'Invalid 7-digit IMO number (Ada SPARK Modulo-10 rejected).',
    ed25519Ok: 'Ed25519 Verified · 64B Aligned .USDZ',
    identityTitle: 'Official record',
    identityNone: "No public official record for this IMO. Enter the details by hand.",
    photoSaved: 'Photo saved for this IMO.',
    needPhoto: "Upload the ship's photo first.",
    forgeBtn: "Forge 3D from IMO",
  },
  el: {
    heading: 'Εισάγετε IMO, επίσημα στοιχεία, φωτογραφία & 3D (.GLB / .USDA / .USDZ)',
    placeholder: '7-ψήφιο IMO (π.χ. 9074729)',
    searchBtn: 'Αναζήτηση & Παραγωγή',
    searchingBtn: 'Εκτέλεση...',
    photoUrlPlaceholder: 'Προαιρετικό URL φωτογραφίας',
    stage1: '1) Επαλήθευση IMO Ada SPARK + Lean 4',
    stage2: '2) Σάρωση Φωτογραφίας Πλοίου',
    stage3: '3) Anti-Junk & SHA-256',
    stage4: '4) Παραγωγή .GLB + OpenUSD (.USDA/.USDZ)',
    wafHint: 'Σε αποκλεισμό WAF/CAPTCHA, σύρετε φωτογραφία ή επικολλήστε URL.',
    invalidImoErr: 'Μη έγκυρος 7-ψήφιος αριθμός IMO.',
    ed25519Ok: 'Ed25519 Επαληθευμένο · 64B .USDZ',
    identityTitle: 'Επίσημο αρχείο',
    identityNone: "Δεν βρέθηκε επίσημο αρχείο για αυτό το IMO. Εισάγετε χειροκίνητα.",
    photoSaved: 'Η φωτογραφία αποθηκεύτηκε.',
    needPhoto: "Ανεβάστε πρώτα φωτογραφία.",
    forgeBtn: "3D από IMO",
  },
  fr: {
    heading: "Saisir l'IMO, infos officielles, photo & 3D (.GLB / .USDA / .USDZ)",
    placeholder: 'IMO 7 chiffres (ex. 9074729)',
    searchBtn: 'Rechercher & Forger',
    searchingBtn: 'Génération...',
    photoUrlPlaceholder: 'URL photo navire optionnelle (secours WAF/CAPTCHA)',
    stage1: '1) Validation IMO Ada SPARK + Lean 4',
    stage2: '2) Scan Photo Multi-Sources',
    stage3: '3) Anti-Junk & Scellement SHA-256',
    stage4: '4) Génération .GLB + OpenUSD (.USDA/.USDZ)',
    wafHint: 'En cas de WAF/CAPTCHA externe, déposez une photo ou indiquez une URL.',
    invalidImoErr: 'Numéro IMO à 7 chiffres invalide (rejeté par Ada SPARK).',
    ed25519Ok: 'Ed25519 Vérifié · .USDZ aligné 64o',
    identityTitle: 'Registre officiel',
    identityNone: "Aucun registre officiel public pour cet IMO. Saisissez à la main.",
    photoSaved: 'Photo enregistrée pour cet IMO.',
    needPhoto: "Téléversez d'abord la photo.",
    forgeBtn: "Forger 3D depuis l'IMO",
  },
};

export interface FleetStudioViewProps {
  onVesselSealed?: (vessel: VerifiedImoVessel) => void;
  onSelectVaultedVessel?: (vessel: VerifiedImoVessel) => void;
  onOpenOnGlobe?: (vessel: VerifiedImoVessel) => void;
  onNotifySuccess?: (msg: string) => void;
  activeBerthDepthMeters?: number;
  /** Task 11 PR 3: Canonical Ship Page & Çekirdek context wiring */
  newMenuEnabled?: boolean;
  oceanIntroEnabled?: boolean;
  selectedVessel?: VerifiedImoVessel | null;
  destinationUnlocode?: string | null;
  destinationName?: string | null;
  deckLogCount?: number;
  pendingCoreShipQuery?: string | null;
  onStartVoyageFromShip?: (imo?: string) => void;
  onAskCore?: (context: CoreScreenContextPayload) => void;
  onShipOnboarded?: (vessel: VerifiedImoVessel, elapsedMs: number) => void;
}

const ARCHETYPE_OPTIONS: ReadonlyArray<{ id: HullArchetype; key: string }> = [
  { id: 'HSC_CATAMARAN', key: 'fleet-arch-hsc-catamaran' },
  { id: 'ROPAX_FERRY', key: 'fleet-arch-ropax-ferry' },
  { id: 'MONOHULL_PAX', key: 'fleet-arch-monohull-pax' },
  { id: 'TUG_PILOT', key: 'fleet-arch-tug-pilot' },
  { id: 'CARGO_TANKER', key: 'fleet-arch-cargo-tanker' },
];

const CLASS_SOCIETIES: readonly ClassificationSocietyId[] = [
  'DNV',
  'TURK_LOYDU',
  'BUREAU_VERITAS',
  'LLOYDS_REGISTER',
  'RINA',
];

/**
 * CAELUS OS — Split-Screen Empty-Start Company & Fleet Studio + 3D `.GLB` / NVIDIA OpenUSD Room
 *
 * Strictly enforces:
 *   - Zero static/demo fleets (empty-start vault until user creates company & adds vessels)
 *   - Pure Frosted Paper OKLCH WCAG AAA surfaces (`#FDFDFE` / `#FFFFFF`, `#0F172A` ink, `.caelus-input`, `tabular-nums`)
 *   - Adaptive Photo-to-GLB (`CPU-Native INT8 <1s` / `NVIDIA TensorRT <50ms`), Custom CAD `.glb`, & Pure Parametric Fallback
 *   - 1-Click Export `.GLB` and NVIDIA OpenUSD (`.usdc`)
 *   - Live Ada SPARK (GNATprove) + Z3/Lean 4 Safety Gate + Spark/RAPIDS Lakehouse Parquet Sync
 */
export const FleetStudioView: React.FC<FleetStudioViewProps> = ({
  onVesselSealed,
  onSelectVaultedVessel,
  onOpenOnGlobe,
  onNotifySuccess,
  activeBerthDepthMeters,
  newMenuEnabled = true,
  oceanIntroEnabled = true,
  selectedVessel = null,
  destinationUnlocode = null,
  destinationName = null,
  deckLogCount = 0,
  pendingCoreShipQuery = null,
  onStartVoyageFromShip,
  onAskCore,
  onShipOnboarded,
}) => {
  const { tf, t, locale } = useI18n();
  const hCopy = IMO_HARVESTER_COPY[locale] ?? IMO_HARVESTER_COPY.en;
  const stageCopy = STAGE_COPY[locale] ?? STAGE_COPY.en;
  const [openStage, setOpenStage] = useState<number>(1);
  const toggleStage = (n: number) => setOpenStage((cur) => (cur === n ? 0 : n));
  const vault = useFleetVaultStore();
  // The active company comes from the company ecosystem (server profile + the member's role),
  // mirrored into the local vault so forge, studio and exports keep using CompanyProfile.
  const [companyCtx, setCompanyCtx] = useState<ActiveCompanyContext | null>(null);
  const [registryShip, setRegistryShip] = useState<RegistryShipSelection['ship'] | null>(null);
  // Prompt 22.6: the registry's ship list also feeds the company profile completeness meter.
  const [registryFleet, setRegistryFleet] = useState<ApiShip[] | undefined>(undefined);
  const registryImoRef = useRef<string | null>(null);
  // The vault stores a normalized id: a server id ending in "-" is kept there without that hyphen.
  const vaultCompanyId = companyCtx ? normalizeCompanyId(companyCtx.company.id) : null;
  const activeCompany = vaultCompanyId
    ? vault.companies.find((c) => c.companyId === vaultCompanyId) ?? null
    : null;
  const canEditFleet = companyCtx ? roleAtLeast(companyCtx.role, 'fleet_manager') : false;
  const vaultRoster = useStudioFleetRoster(vault.vessels, vaultCompanyId ?? vault.activeCompanyId);
  // bumped when a photo upload changes a company ship's main photo, so the fleet strip shows it
  const [fleetPhotoRev, setFleetPhotoRev] = useState(0);
  const companyRoster = useCompanyFleetShips(
    companyCtx?.company.id ?? null,
    activeCompany?.brandColorHex ?? '#38BDF8',
    useMemo(() => ({ registryShip, fleetPhotoRev }), [registryShip, fleetPhotoRev])
  );
  const fleetRoster = mergeStudioFleet(companyRoster, vaultRoster);

  const handleActiveCompanyChange = (ctx: ActiveCompanyContext | null) => {
    setCompanyCtx(ctx);
    setRegistryShip(null);
    registryImoRef.current = null;
    if (!ctx) return;
    const c = ctx.company;
    fleetVaultStore.upsertCompanyProfile({
      companyId: c.id,
      legalName: c.legal_name,
      shortCode: (c.short_code || c.legal_name.slice(0, 4)).toUpperCase(),
      brandColorHex: c.brand_color || '#1E3A5F',
      accentColorHex: c.accent_color || '#0369A1',
      homePortUnLocode: c.home_port_unlocode || '',
      logoAssetSha256: null,
      logoDataUrl: ctx.logoDataUrl,
      createdAtIso: c.created_at,
    });
  };

  useEffect(() => {
    void fleetVaultStore.hydrateFromIdb();
    const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
    if (!isJsdom) {
      void fleetVaultStore.syncFromCarbonDaemon();
    }
    return () => {
      ship3dPollAbortRef.current?.abort();
    };
  }, []);

  // Structured Vessel Technical Form State (clean empty-start, zero hardcoded demo vessel)
  const [vesselName, setVesselName] = useState<string>('');
  const [imoInput, setImoInput] = useState<string>('');
  const [mmsiInput, setMmsiInput] = useState<string>('');
  const [flagInput, setFlagInput] = useState<string>('');
  const [classSociety, setClassSociety] = useState<ClassificationSocietyId | null>(null);
  // Null until somebody says what kind of ship it is; the empty stage still needs one hull shape to draw.
  const [hullChoice, setHullChoice] = useState<HullArchetype | null>(null);
  const hullArchetype: HullArchetype = hullChoice ?? 'HSC_CATAMARAN';
  // 0 = not given yet. Shown as a dash; no model is built and nothing is sealed until all three are known.
  const [loaMeters, setLoaMeters] = useState<number>(0);
  const [beamMeters, setBeamMeters] = useState<number>(0);
  const [draftMeters, setDraftMeters] = useState<number>(0);
  const [dimSources, setDimSources] = useState<{
    loa: 'official' | 'manual' | 'unknown';
    beam: 'official' | 'manual' | 'unknown';
    draft: 'official' | 'manual' | 'unknown';
  }>({ loa: 'unknown', beam: 'unknown', draft: 'unknown' });
  const sizeKnown = loaMeters > 0 && beamMeters > 0 && draftMeters > 0;
  const overallDimProvenance: 'official' | 'manual' | 'unknown' = !sizeKnown
    ? 'unknown'
    : dimSources.loa === 'official' && dimSources.beam === 'official' && dimSources.draft === 'official'
      ? 'official'
      : dimSources.loa === 'manual' || dimSources.beam === 'manual' || dimSources.draft === 'manual'
        ? 'manual'
        : 'unknown';
  const currentDimsRef = useRef({ loa: 0, beam: 0, draft: 0 });
  currentDimsRef.current = { loa: loaMeters, beam: beamMeters, draft: draftMeters };
  const [sizeAsked, setSizeAsked] = useState<boolean>(false);
  const [photoAwaitingSize, setPhotoAwaitingSize] = useState<boolean>(false);
  const [serviceSpeedKnots, setServiceSpeedKnots] = useState<number>(0);
  const [paxCapacity, setPaxCapacity] = useState<number>(0);
  const [carCapacity, setCarCapacity] = useState<number>(0);
  const [flipBowZ, setFlipBowZ] = useState<boolean>(false);
  const [photoBowSide, setPhotoBowSide] = useState<'left' | 'right' | null>(null);

  // Dropzone & 3D Forge State
  const [dropMode, setDropMode] = useState<'photo' | 'cad'>('photo');
  const [dragOver, setDragOver] = useState<boolean>(false);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [otherSideFile, setOtherSideFile] = useState<File | null>(null);
  // Legacy 3D engines live behind "Diğer yollar" and stay null until explicitly chosen, so nothing auto-starts or downloads.
  const [modelEngine, setModelEngine] = useState<VesselModelEngine | null>(null);
  const [otherWaysOpen, setOtherWaysOpen] = useState<boolean>(false);
  const [generativeFallback, setGenerativeFallback] = useState<string | null>(null);
  const [modelProvenance, setModelProvenance] = useState<TwinPartProvenance[]>([]);
  const [ship3dProvenance, setShip3dProvenance] = useState<StudioShip3dProvenanceState | null>(null);
  const ship3dPollAbortRef = useRef<AbortController | null>(null);
  const [photoReading, setPhotoReading] = useState<{ yawDeg: number; outlineUncertain: boolean } | null>(null);
  const [otherSidePreviewUrl, setOtherSidePreviewUrl] = useState<string | null>(null);
  const otherSideInputRef = useRef<HTMLInputElement | null>(null);
  const [forging, setForging] = useState<boolean>(false);
  const [forgeProgressPct, setForgeProgressPct] = useState<number>(0);
  const [forgeStatusMsg, setForgeStatusMsg] = useState<string | null>(null);
  const [forgeError, setForgeError] = useState<string | null>(null);
  const [forgedOutcome, setForgedOutcome] = useState<AdaptiveForgeOutcome | null>(null);
  const [sealedEd25519Hex, setSealedEd25519Hex] = useState<string | null>(null);
  const [daemonSparkVerdict, setDaemonSparkVerdict] = useState<CarbonSparkGateVerdict | null>(null);
  const [imoSearchQuery, setImoSearchQuery] = useState<string>('');
  const [photoUrlFallback, setPhotoUrlFallback] = useState<string>('');
  const [harvestingImo] = useState<boolean>(false);
  const [harvestStages] = useState<ImoHarvestStage[]>([]);
  const [harvestReport] = useState<ImoHarvestAndForgeResponse | null>(null);
  const [harvestError, setHarvestError] = useState<string | null>(null);
  const [daemonUsdaText] = useState<string>('');

  const [officialIdentity, setOfficialIdentity] = useState<OfficialImoIdentity | null>(null);
  const [identityState, setIdentityState] = useState<'idle' | 'loading' | 'found' | 'none'>('idle');
  const [photoSavedFor, setPhotoSavedFor] = useState<string | null>(null);

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const cadInputRef = useRef<HTMLInputElement | null>(null);

  const cleanImo = imoInput.replace(/\D/g, '').slice(0, 7);
  const imoIsValid = cleanImo.length === 7 && validateImoNumber(cleanImo);
  const stageDone = [Boolean(activeCompany), imoIsValid && vesselName.trim().length > 0, Boolean(photoFile), Boolean(forgedOutcome)];
  const firstOpen = stageDone.findIndex((d) => !d);
  const stageStatus: StageStatus[] = stageDone.map((d, i) => (d ? 'done' : i === firstOpen ? 'active' : 'todo'));
  // The step that becomes current opens by itself; earlier steps stay as the user left them.
  // The ship step stays open while its size is still missing or somebody is typing in its form: it used
  // to fold away after the first letter of the name, taking the size boxes with it.
  useEffect(() => {
    const next = firstOpen === -1 ? 4 : firstOpen + 1;
    const typingShip = Boolean(document.activeElement?.closest('[data-testid="fleet-vessel-form-section"]'));
    setOpenStage((cur) => (cur === 2 && next > 2 && (!sizeKnown || typingShip) ? 2 : next));
    // Only a change of step moves the plan; sizeKnown alone must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstOpen]);

  const applySealedParticulars = (rec: SealedFleetVesselRecord) => {
    setFlagInput(rec.flag);
    setHullChoice(rec.shipTypeText === null ? null : rec.hullArchetype);
    setLoaMeters(rec.loaMeters);
    setBeamMeters(rec.beamMeters);
    setDraftMeters(rec.draftMeters);
    const meta = loadOnboardedShipMeta(rec.imo);
    const srcOf = (k: 'loaMeters' | 'beamMeters' | 'draftMeters'): 'official' | 'manual' | 'unknown' => {
      const p = meta?.fieldProvenance?.[k];
      if (p === 'official' && Boolean(meta?.fieldSources?.[k])) return 'official';
      if (p === 'manual') return 'manual';
      return 'unknown';
    };
    setDimSources({ loa: srcOf('loaMeters'), beam: srcOf('beamMeters'), draft: srcOf('draftMeters') });
  };

  useEffect(() => {
    const onSelectWay = (ev: Event) => {
      const way = (ev as CustomEvent<{ way?: string }>).detail?.way;
      setOtherWaysOpen(true);
      if (way === 'cad') {
        setDropMode('cad');
        setOpenStage(3);
      } else if (way === 'generative' || way === 'depth' || way === 'twin' || way === 'photo') {
        setModelEngine(way);
        setOpenStage(4);
      }
    };
    window.addEventListener('caelus:select-legacy-3d-way', onSelectWay);
    return () => window.removeEventListener('caelus:select-legacy-3d-way', onSelectWay);
  }, []);

  // Task 11 PR 3: Hydrate IMO/vessel query when routed from top-center Çekirdek bar
  useEffect(() => {
    if (!pendingCoreShipQuery) return;
    const digits = pendingCoreShipQuery.replace(/\D/g, '');
    if (digits.length === 7) {
      setImoInput(digits);
      const sealed = vault.vessels.find((v) => v.imo === digits);
      if (sealed) {
        setVesselName(sealed.name);
        applySealedParticulars(sealed);
      }
    } else {
      const qLower = pendingCoreShipQuery.trim().toLowerCase();
      const sealed = vault.vessels.find((v) => v.name.toLowerCase().includes(qLower));
      if (sealed) {
        setImoInput(sealed.imo);
        setVesselName(sealed.name);
        applySealedParticulars(sealed);
      }
    }
  }, [pendingCoreShipQuery, vault.vessels]);

  const canonicalShipSummary: CanonicalShipSummary | null = useMemo(() => {
    if (imoIsValid) {
      return {
        imo: cleanImo,
        name: vesselName.trim() || officialIdentity?.name || `IMO ${cleanImo}`,
        flagIso2: officialIdentity?.flagIso2 ?? (flagInput || null),
        shipType: hullChoice,
        loaMeters: loaMeters || null,
        beamMeters: beamMeters || null,
        draftMeters: draftMeters || null,
      };
    }
    if (selectedVessel) {
      return {
        imo: selectedVessel.imo,
        name: selectedVessel.name,
        flagIso2: selectedVessel.flag ?? null,
        shipType: selectedVessel.shipTypeUnknown ? null : selectedVessel.hullType ?? null,
        loaMeters: selectedVessel.hasVerifiedParticulars ? selectedVessel.loaMeters : null,
        beamMeters: selectedVessel.hasVerifiedParticulars ? selectedVessel.beamMeters : null,
        draftMeters: selectedVessel.hasVerifiedParticulars ? selectedVessel.draftMeters : null,
      };
    }
    return null;
  }, [
    imoIsValid,
    cleanImo,
    vesselName,
    officialIdentity,
    flagInput,
    hullChoice,
    loaMeters,
    beamMeters,
    draftMeters,
    selectedVessel,
  ]);

  const homePort = activeCompany ? getPortByUnlocode(activeCompany.homePortUnLocode) : null;
  const knownBerthDepth = activeBerthDepthMeters ?? homePort?.maxDepthMeters ?? null;
  const effectiveBerthDepth = knownBerthDepth ?? Math.max(10, draftMeters + 3.5);
  const activePortUnlocode = activeCompany?.homePortUnLocode || undefined;

  // Live sea state for the digital twin's motion: at the ship's last AIS position, or (from the
  // port-entry step) at the chosen port. Without either the hull stays level; nothing is invented.
  const [shipSeaCtx, setShipSeaCtx] = useState<TwinSeaContext | null>(null);
  const [panelSeaCtx, setPanelSeaCtx] = useState<TwinSeaContext | null>(null);
  useEffect(() => {
    setShipSeaCtx(null);
    setPanelSeaCtx(null);
    const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
    if (isJsdom || !imoIsValid) return;
    const ctrl = new AbortController();
    void fetchVoyageEta(buildVoyageEtaUrl({ imo: cleanImo }), ctrl.signal).then((j) => {
      if (ctrl.signal.aborted || !j?.position || !j.seaAtShip) return;
      setShipSeaCtx({
        sample: j.seaAtShip,
        where: 'ship',
        placeLabel: `${j.position.lat.toFixed(2)}°, ${j.position.lon.toFixed(2)}°`,
        headingDeg: j.position.headingDeg ?? j.position.cogDeg,
        speedKn: j.speed.kn,
      });
    });
    return () => ctrl.abort();
  }, [cleanImo, imoIsValid]);
  const twinSeaCtx = panelSeaCtx?.where === 'ship' ? panelSeaCtx : shipSeaCtx ?? panelSeaCtx;

  // Best-effort live Ada SPARK C-ABI verification via CARBON daemon when dimensions/IMO update
  useEffect(() => {
    const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
    if (isJsdom || cleanImo.length !== 7 || !sizeKnown) {
      setDaemonSparkVerdict(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void verifyAdaSparkViaCarbonDaemon({
        imoNumber: Number(cleanImo),
        vesselLoaMm: Math.round(loaMeters * 1000),
        vesselBeamMm: Math.round(beamMeters * 1000),
        vesselDraftMm: Math.round(draftMeters * 1000),
        portDepthMm: Math.round(effectiveBerthDepth * 1000),
        minUkcMm: 1200,
        portUnlocode: activePortUnlocode,
      }).then((v) => {
        if (!cancelled) setDaemonSparkVerdict(v);
      });
    }, 240);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cleanImo, sizeKnown, loaMeters, beamMeters, draftMeters, effectiveBerthDepth, activePortUnlocode]);

  const formalGate = useMemo(
    () =>
      evaluateFormalVesselSafetyGate({
        imoNumber: cleanImo,
        loaMeters,
        beamMeters,
        draftMeters,
        berthDepthMeters: effectiveBerthDepth,
        portUnlocode: activePortUnlocode,
        triangleCount: forgedOutcome?.triangleCount,
        sizeBytes: forgedOutcome?.sizeBytes,
        glbSha256: forgedOutcome?.sha256,
        ed25519SignatureHex: sealedEd25519Hex,
        nativeAdaSparkLinked: forgedOutcome?.nativeAdaSparkLinked,
        daemonVerdict: daemonSparkVerdict,
      }),
    [
      cleanImo,
      loaMeters,
      beamMeters,
      draftMeters,
      effectiveBerthDepth,
      activePortUnlocode,
      forgedOutcome?.triangleCount,
      forgedOutcome?.sizeBytes,
      forgedOutcome?.sha256,
      forgedOutcome?.nativeAdaSparkLinked,
      sealedEd25519Hex,
      daemonSparkVerdict,
    ]
  );

  const activeExecutionTier: ExecutionTier =
    forgedOutcome?.executionTier ?? 'CPU_NATIVE_INT8';

  // Say what is missing next to the button that was pressed, and take the user to the first empty box.
  const askForSize = () => {
    setSizeAsked(true);
    setOpenStage(2);
    const missing = !(loaMeters > 0) ? 'loa' : !(beamMeters > 0) ? 'beam' : 'draft';
    setTimeout(() => {
      const box = document.querySelector<HTMLInputElement>(`[data-testid="fleet-${missing}-input"]`);
      box?.scrollIntoView?.({ block: 'center' });
      box?.focus({ preventScroll: true });
    }, 0);
  };

  const runAdaptiveForge = async (
    overridePhoto?: File | null,
    forceParametric = false,
    overrideSpec?: {
      imoNumber?: number;
      hullArchetype?: HullArchetype;
      loaMeters?: number;
      beamMeters?: number;
      draftMeters?: number;
      vesselName?: string;
      bowSide?: 'auto' | 'left' | 'right';
      otherSideFile?: File | null;
      engine?: VesselModelEngine;
    }
  ) => {
    const imoNum = overrideSpec?.imoNumber ?? (imoIsValid ? Number(cleanImo) : 9000007);
    const effArch = overrideSpec?.hullArchetype ?? hullArchetype;
    const effLoa = overrideSpec?.loaMeters ?? loaMeters;
    const effBeam = overrideSpec?.beamMeters ?? beamMeters;
    const effDraft = overrideSpec?.draftMeters ?? draftMeters;
    if (!(effLoa > 0 && effBeam > 0 && effDraft > 0)) {
      // A model of a made-up size is worse than none: keep the photo, ask for the size, build after that.
      setPhotoAwaitingSize(!forceParametric && Boolean(overridePhoto !== undefined ? overridePhoto : photoFile));
      askForSize();
      return;
    }
    setPhotoAwaitingSize(false);
    const effName = overrideSpec?.vesselName?.trim() || vesselName.trim() || `IMO ${imoNum}`;
    setForging(true);
    setForgeError(null);
    setForgeProgressPct(28);
    setSealedEd25519Hex(null);
    try {
      const targetPhoto = forceParametric ? null : overridePhoto !== undefined ? overridePhoto : photoFile;
      const result = await forgeVesselAdaptive(
        {
          companyId: activeCompany?.companyId ?? 'unassigned-draft',
          imoNumber: imoNum,
          hullArchetype: effArch,
          loaMm: Math.round(Math.max(10, effLoa) * 1000),
          beamMm: Math.round(Math.max(3, effBeam) * 1000),
          draftMm: Math.round(Math.max(0.5, effDraft) * 1000),
          ukcMm: Math.round(Math.max(0.5, formalGate.effectiveUkcMeters) * 1000),
          flipBowZ,
          brandColorHex: activeCompany?.brandColorHex ?? '#312E81',
          accentColorHex: activeCompany?.accentColorHex ?? '#0369A1',
          photoFile: targetPhoto,
          vesselName: effName,
          hasVehicleRamp: carCapacity > 0 || effArch === 'ROPAX_FERRY',
        },
        {
          companyName: activeCompany?.legalName ?? 'CAELUS',
          berthDepthMeters: effectiveBerthDepth,
        }
      );
      let finalResult = result;
      const chosenEngine: VesselModelEngine = overrideSpec?.engine ?? modelEngine ?? 'twin';
      if (targetPhoto) {
        // The user's own photo is turned into a 3D model inside the app (vessel segmentation, a
        // silhouette-true hull at the entered dimensions, the photo wrapped on it). The parametric
        // hull above only supplies the safety gate and is replaced by the photo model.
        setForgeProgressPct(45);
        setForgeStatusMsg(stageCopy.modelling);
        setPhotoReading(null);
        // The photo is modelled even before a valid IMO is entered; only a valid IMO keys the model vault.
        const { modelUploadedPhoto } = await import('../../three/uploadedPhotoModel');
        const neural = await modelUploadedPhoto({
          file: targetPhoto,
          imo: imoNum >= 1_000_000 && validateImoNumber(String(imoNum)) ? String(imoNum) : 'DRAFT',
          vesselName: effName,
          loaMeters: effLoa,
          beamMeters: effBeam,
          draftMeters: effDraft,
          bowSide: overrideSpec?.bowSide ?? 'auto',
          otherSideFile: overrideSpec?.otherSideFile !== undefined ? overrideSpec.otherSideFile : otherSideFile,
          // both the official ship class and the chosen hull type: either can say catamaran or container ship
          vesselType: [officialIdentity?.shipClass, effArch].filter(Boolean).join(' / '),
          engine: chosenEngine,
          onProgress: (stage, fraction) => {
            const base = stage === 'segmenting' ? 45 : stage === 'depth' || stage === 'generating' ? 60 : 80;
            setForgeProgressPct(Math.round(base + fraction * (stage === 'generating' ? 19 : 14)));
            setForgeStatusMsg(
              stage === 'generating'
                ? stageCopy.generating
                : fraction > 0 && fraction < 1 && stage !== 'building'
                  ? stageCopy.aiDownload
                  : stageCopy.modelling
            );
          },
        });
        setGenerativeFallback(neural.ok && typeof neural.stats.generativeFallback === 'string' ? neural.stats.generativeFallback : null);
        if (neural.ok) {
          setPhotoBowSide(neural.stats.bowSide);
          setModelProvenance(neural.provenance);
          setPhotoReading({
            yawDeg: typeof neural.stats.cameraYawDeg === 'number' ? neural.stats.cameraYawDeg : 0,
            outlineUncertain: neural.stats.outlineUncertain === true,
          });
          finalResult = withNeuralPhotoMesh(
            result,
            neural.glbBytes,
            {
              companyId: activeCompany?.companyId ?? 'unassigned-draft',
              imoNumber: imoNum,
              hullArchetype: effArch,
              loaMm: Math.round(Math.max(10, effLoa) * 1000),
              beamMm: Math.round(Math.max(3, effBeam) * 1000),
              draftMm: Math.round(Math.max(0.5, effDraft) * 1000),
              flipBowZ,
              brandColorHex: activeCompany?.brandColorHex ?? '#312E81',
              accentColorHex: activeCompany?.accentColorHex ?? '#0369A1',
              photoFile: targetPhoto,
              vesselName: effName,
            } as Parameters<typeof withNeuralPhotoMesh>[2],
            { companyName: activeCompany?.legalName ?? 'CAELUS', berthDepthMeters: effectiveBerthDepth, generationMs: neural.generationMs }
          );
        } else {
          const why =
            neural.reason === 'NO_VESSEL_IN_PHOTO' || neural.reason === 'HULL_TOO_SMALL'
              ? stageCopy.noVesselInPhoto
              : neural.reason === 'PHOTO_NOT_READABLE'
                ? stageCopy.photoUnreadable
                : neural.reason;
          setForgeError(`${stageCopy.modelFailed}. ${why}`);
        }
      }
      setForgeProgressPct(100);
      setForgedOutcome(finalResult);
      const activeEng: VesselModelEngine = overrideSpec?.engine ?? modelEngine ?? 'twin';
      const inBrowserEngineLabel =
        activeEng === 'twin'
          ? stageCopy.engineTwin
          : activeEng === 'photo'
            ? stageCopy.enginePhoto
            : stageCopy.engineDepth;
      const inBrowserTs = new Date().toISOString();
      setShip3dProvenance({
        provenance: 'in-browser',
        engineLabel: inBrowserEngineLabel,
        createdUtc: inBrowserTs,
        blenderStatus: null,
        pixal3dStatus: null,
        rejectionReason: null,
      });
      setForgeStatusMsg(
        tf('studio-forge-ready', {
          tris: finalResult.triangleCount,
          kb: Math.max(1, Math.round(finalResult.sizeBytes / 1024)),
          ms: finalResult.generationMs,
        })
      );

      // Non-blocking two-stage server upgrade: runs ONLY when a legacy photo engine was explicitly requested,
      // never on pure parametric fallback, and never swaps in a model built for mismatched dimensions.
      const validImoStr = imoNum >= 1_000_000 && validateImoNumber(String(imoNum)) ? String(imoNum) : null;
      const isJsdomEnv = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
      if (validImoStr && !forceParametric && targetPhoto && (overrideSpec?.engine ?? modelEngine) !== null && !isJsdomEnv && typeof fetch === 'function') {
        ship3dPollAbortRef.current?.abort();
        const ctrl = new AbortController();
        ship3dPollAbortRef.current = ctrl;
        const shipTypeStr = [officialIdentity?.shipClass, effArch].filter(Boolean).join(' / ');
        const baseForSwap = finalResult;
        const swapInputSpec = {
          companyId: activeCompany?.companyId ?? 'unassigned-draft',
          imoNumber: imoNum,
          hullArchetype: effArch,
          loaMm: Math.round(Math.max(10, effLoa) * 1000),
          beamMm: Math.round(Math.max(3, effBeam) * 1000),
          draftMm: Math.round(Math.max(0.5, effDraft) * 1000),
          flipBowZ,
          brandColorHex: activeCompany?.brandColorHex ?? '#312E81',
          accentColorHex: activeCompany?.accentColorHex ?? '#0369A1',
          photoFile: targetPhoto,
          vesselName: effName,
        } as Parameters<typeof withNeuralPhotoMesh>[2];
        const swapOpts = {
          companyName: activeCompany?.legalName ?? 'CAELUS',
          berthDepthMeters: effectiveBerthDepth,
          generationMs: finalResult.generationMs,
        };

        void (async () => {
          let appliedStage: 'none' | 'blender' | 'pixal3d' = 'none';
          let rejectedPixalJobId: string | null = null;

          // Enqueue Blender + Pixal3D jobs when signed into a company with a real photo.
          if (companyCtx && targetPhoto) {
            const enq = await enqueueShip3dJob(
              {
                imo: validImoStr,
                companyId: companyCtx.company.id,
                vesselName: effName,
                shipType: shipTypeStr || null,
                loaMeters: effLoa,
                beamMeters: effBeam,
                draftMeters: effDraft,
                bowSide: overrideSpec?.bowSide ?? 'auto',
                photoFile: targetPhoto,
                otherSideFile: overrideSpec?.otherSideFile !== undefined ? overrideSpec.otherSideFile : otherSideFile,
              },
              fetch,
              ctrl.signal
            );
            if (!ctrl.signal.aborted && enq.ok) {
              setShip3dProvenance((prev) =>
                prev
                  ? {
                      ...prev,
                      blenderStatus: enq.jobs.blender?.status ?? prev.blenderStatus,
                      pixal3dStatus: enq.jobs.pixal3d?.status ?? prev.pixal3dStatus,
                    }
                  : prev
              );
            }
          }

          for (let poll = 0; poll < 40 && !ctrl.signal.aborted; poll += 1) {
            if (
              Math.abs(currentDimsRef.current.loa - effLoa) > 0.05 ||
              Math.abs(currentDimsRef.current.beam - effBeam) > 0.05
            ) {
              break;
            }
            const status = await fetchBestShip3dModel(validImoStr, fetch, ctrl.signal);
            if (ctrl.signal.aborted || !status) break;

            const blenderJob = status.jobs.blender;
            const pixalJob = status.jobs.pixal3d;
            setShip3dProvenance((prev) =>
              prev
                ? {
                    ...prev,
                    blenderStatus: blenderJob?.status ?? null,
                    pixal3dStatus: pixalJob?.status ?? null,
                    rejectionReason:
                      prev.rejectionReason ??
                      (pixalJob?.status === 'failed' && pixalJob.error?.startsWith('PHOTO_PROFILE_MISMATCH:')
                        ? pixalJob.error.slice('PHOTO_PROFILE_MISMATCH:'.length)
                        : null),
                  }
                : prev
            );

            // Stage 1: swap to Blender base model as soon as ready
            if (blenderJob?.status === 'done' && appliedStage === 'none') {
              const dl = await downloadAndValidateServerShip3dGlb({
                imo: validImoStr,
                stage: 'blender',
                jobId: blenderJob.id,
                dims: { loaMeters: effLoa, beamMeters: effBeam },
                vesselType: shipTypeStr || null,
                signal: ctrl.signal,
              });
              if (!ctrl.signal.aborted && dl.ok) {
                appliedStage = 'blender';
                void saveImoVesselGlbToVault(validImoStr, dl.glbBytes).catch(() => undefined);
                const upgraded = withNeuralPhotoMesh(baseForSwap, dl.glbBytes, swapInputSpec, swapOpts);
                setForgedOutcome(upgraded);
                setShip3dProvenance((prev) => ({
                  provenance: 'blender-base',
                  engineLabel: 'blender-base',
                  createdUtc: dl.createdUtc ?? blenderJob.updated_utc,
                  blenderStatus: blenderJob.status,
                  pixal3dStatus: pixalJob?.status ?? prev?.pixal3dStatus ?? null,
                  rejectionReason: prev?.rejectionReason ?? null,
                }));
              }
            }

            // Stage 2: swap to Pixal3D upgrade if done AND passes photoProfileCheck.ts
            if (pixalJob?.status === 'done' && appliedStage !== 'pixal3d' && rejectedPixalJobId !== pixalJob.id) {
              const dl = await downloadAndValidateServerShip3dGlb({
                imo: validImoStr,
                stage: 'pixal3d',
                jobId: pixalJob.id,
                dims: { loaMeters: effLoa, beamMeters: effBeam },
                vesselType: shipTypeStr || null,
                bowSide: overrideSpec?.bowSide ?? 'auto',
                photoBlob: targetPhoto,
                signal: ctrl.signal,
              });
              if (!ctrl.signal.aborted) {
                if (dl.ok) {
                  appliedStage = 'pixal3d';
                  void saveImoVesselGlbToVault(validImoStr, dl.glbBytes).catch(() => undefined);
                  const upgraded = withNeuralPhotoMesh(baseForSwap, dl.glbBytes, swapInputSpec, swapOpts);
                  setForgedOutcome(upgraded);
                  setShip3dProvenance({
                    provenance: 'pixal3d',
                    engineLabel: 'pixal3d',
                    createdUtc: dl.createdUtc ?? pixalJob.updated_utc,
                    blenderStatus: blenderJob?.status ?? 'done',
                    pixal3dStatus: 'done',
                    rejectionReason: null,
                  });
                } else if (dl.rejectedByProfileCheck) {
                  // Keep previous model (`blender-base` or in-browser twin) and record why
                  rejectedPixalJobId = pixalJob.id;
                  setShip3dProvenance((prev) =>
                    prev
                      ? {
                          ...prev,
                          pixal3dStatus: 'failed',
                          rejectionReason: dl.reason,
                        }
                      : prev
                  );
                }
              }
            }

            const stillPending =
              blenderJob?.status === 'queued' ||
              blenderJob?.status === 'running' ||
              pixalJob?.status === 'queued' ||
              pixalJob?.status === 'running';
            if (!stillPending) break;

            await new Promise<void>((resolve) => {
              const pollTimer = setTimeout(resolve, 12_000);
              ctrl.signal.addEventListener(
                'abort',
                () => {
                  clearTimeout(pollTimer);
                  resolve();
                },
                { once: true }
              );
            });
          }
        })();
      }
    } catch {
      setForgeError(tf('studio-forge-error'));
    } finally {
      setForging(false);
    }
  };

  // Official particulars for a typed IMO (Wikidata + Digitraffic). No scanning; unknown fields stay empty.
  useEffect(() => {
    const imo = imoSearchQuery.replace(/\D/g, '').slice(0, 7);
    setOfficialIdentity(null);
    if (imo.length !== 7 || !validateImoNumber(imo) || typeof fetch !== 'function') {
      setIdentityState('idle');
      return;
    }
    if (/jsdom/i.test(typeof navigator !== 'undefined' ? navigator.userAgent || '' : '')) return;
    let cancelled = false;
    setIdentityState('loading');
    setImoInput(imo);
    void (async () => {
      try {
        const [res, saved, savedOther] = await Promise.all([
          fetch(`/api/v1/fleet/imo/${imo}/identity`),
          loadVesselPhoto(imo),
          loadVesselOtherSidePhoto(imo),
        ]);
        if (cancelled) return;
        if (registryImoRef.current === imo) {
          // photos of a company ship come from the company fleet, set when it was opened
        } else if (savedOther) {
          setOtherSideFile(new File([savedOther.blob], savedOther.name, { type: savedOther.mime }));
          setOtherSidePreviewUrl(URL.createObjectURL(savedOther.blob));
        } else {
          setOtherSideFile(null);
          setOtherSidePreviewUrl(null);
        }
        if (saved && registryImoRef.current !== imo) {
          const f = new File([saved.blob], saved.name, { type: saved.mime });
          setPhotoFile(f);
          setPhotoPreviewUrl(URL.createObjectURL(saved.blob));
          setPhotoSavedFor(imo);
        } else {
          setPhotoSavedFor(null);
        }
        const data = res.ok ? ((await res.json()) as OfficialImoIdentity & { ok?: boolean }) : null;
        if (cancelled) return;
        if (!data || !data.ok || !data.found) {
          setIdentityState('none');
          if (registryImoRef.current !== imo) {
            setDimSources((prev) => ({
              loa: prev.loa === 'official' ? 'unknown' : prev.loa,
              beam: prev.beam === 'official' ? 'unknown' : prev.beam,
              draft: prev.draft === 'official' ? 'unknown' : prev.draft,
            }));
          }
          return;
        }
        setOfficialIdentity(data);
        setIdentityState('found');
        // A ship opened from the company fleet keeps the values its members entered.
        if (registryImoRef.current === imo) return;
        if (data.name) setVesselName(data.name);
        const hasLoa = Boolean(data.loaMm && data.loaMm > 5_000);
        const hasBeam = Boolean(data.beamMm && data.beamMm > 2_000);
        const hasDraft = Boolean(data.draftMm && data.draftMm > 500);
        if (hasLoa) setLoaMeters(Math.round(data.loaMm! / 100) / 10);
        if (hasBeam) setBeamMeters(Math.round(data.beamMm! / 100) / 10);
        if (hasDraft) setDraftMeters(Math.round(data.draftMm! / 100) / 10);
        setDimSources((prev) => ({
          loa: hasLoa ? 'official' : prev.loa === 'official' ? 'unknown' : prev.loa,
          beam: hasBeam ? 'official' : prev.beam === 'official' ? 'unknown' : prev.beam,
          draft: hasDraft ? 'official' : prev.draft === 'official' ? 'unknown' : prev.draft,
        }));
      } catch {
        if (!cancelled) setIdentityState('none');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [imoSearchQuery]);

  // Forge from the official identity plus the photo the user uploaded (no photo scanning).
  const handleManualImoForge = async () => {
    const imo = imoSearchQuery.replace(/\D/g, '').slice(0, 7);
    if (imo.length !== 7 || !validateImoNumber(imo)) {
      setHarvestError(hCopy.invalidImoErr);
      return;
    }
    if (!photoFile) {
      setHarvestError(hCopy.needPhoto);
      return;
    }
    setHarvestError(null);
    setImoInput(imo);
    await runAdaptiveForge(photoFile, false, { imoNumber: Number(imo), vesselName: vesselName.trim() || undefined });
  };

  const uploadToCompanyFleet = (file: File, view: 'starboard' | 'port') => {
    if (!companyCtx || !registryShip || !canEditFleet || registryShip.imo !== cleanImo) return;
    const cid = companyCtx.company.id;
    const sid = registryShip.id;
    void companyApi
      .uploadPhoto(cid, sid, file, view)
      .then((r) => r.photo_id)
      // the same bytes were uploaded before: use that photo
      .catch((e: unknown) => (e instanceof CompanyApiError && typeof e.body.photo_id === 'string' ? e.body.photo_id : null))
      .then(async (photoId) => {
        // The photo put on the studio's main photo step is the one the model is built from: it becomes
        // the ship's main photo, so the fleet card and the next opening show and model it too.
        if (photoId && view === 'starboard') await companyApi.updatePhoto(cid, sid, photoId, { is_primary: true });
        setFleetPhotoRev((n) => n + 1);
      })
      .catch(() => {
        // no permission: the local model still works
      });
  };

  const handleOpenRegistryShip = async (sel: RegistryShipSelection) => {
    const s = sel.ship;
    registryImoRef.current = s.imo;
    setRegistryShip(s);
    setImoInput(s.imo);
    setImoSearchQuery(s.imo);
    setVesselName(s.name);
    setMmsiInput(s.mmsi ? String(s.mmsi) : '');
    // What the company did not enter stays unknown; it must not keep the previous ship's value.
    const loa = typeof s.loa_m === 'number' ? s.loa_m : 0;
    const beam = typeof s.beam_m === 'number' ? s.beam_m : 0;
    const draft = typeof s.draft_m === 'number' ? s.draft_m : 0;
    setFlagInput(s.flag_iso2 ? String(s.flag_iso2) : '');
    setLoaMeters(loa);
    setBeamMeters(beam);
    setDraftMeters(draft);
    const fs = s.field_sources ?? {};
    const mapSrc = (val: number, k: string): 'official' | 'manual' | 'unknown' =>
      val <= 0 ? 'unknown' : fs[k] === 'official' ? 'official' : fs[k] === 'manual' ? 'manual' : 'unknown';
    setDimSources({
      loa: mapSrc(loa, 'loa_m'),
      beam: mapSrc(beam, 'beam_m'),
      draft: mapSrc(draft, 'draft_m'),
    });
    setServiceSpeedKnots(typeof s.service_speed_kn === 'number' ? s.service_speed_kn : 0);
    setPaxCapacity(typeof s.passengers === 'number' ? s.passengers : 0);
    setCarCapacity(typeof s.cars === 'number' ? s.cars : 0);
    setForgedOutcome(null);
    if (sel.otherSidePhoto) {
      setOtherSideFile(new File([sel.otherSidePhoto], `${s.name} · 2`, { type: sel.otherSidePhoto.type }));
      setOtherSidePreviewUrl(URL.createObjectURL(sel.otherSidePhoto));
    } else {
      setOtherSideFile(null);
      setOtherSidePreviewUrl(null);
    }
    if (sel.primaryPhoto) {
      const f = new File([sel.primaryPhoto], s.name, { type: sel.primaryPhoto.type });
      setPhotoFile(f);
      setPhotoPreviewUrl(URL.createObjectURL(sel.primaryPhoto));
      setPhotoSavedFor(s.imo);
      setOpenStage(4);
      // Legacy 3D engines run only when explicitly chosen under "Diğer yollar".
      if (modelEngine !== null) {
        await runAdaptiveForge(f, false, {
          imoNumber: Number(s.imo),
          vesselName: s.name,
          loaMeters: loa,
          beamMeters: beam,
          draftMeters: draft,
          engine: modelEngine,
          ...(sel.otherSidePhoto ? { otherSideFile: new File([sel.otherSidePhoto], `${s.name} · 2`, { type: sel.otherSidePhoto.type }) } : {}),
        });
      }
    } else {
      setPhotoFile(null);
      setPhotoPreviewUrl(null);
      setPhotoSavedFor(null);
      setOpenStage(3);
    }
  };

  const handlePhotoSelected = async (file: File | null | undefined) => {
    if (!file) return;
    if (imoIsValid) {
      void saveVesselPhoto(cleanImo, file, file.name).then(() => setPhotoSavedFor(cleanImo));
    }
    uploadToCompanyFleet(file, 'starboard');
    setPhotoFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPhotoPreviewUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
    if (modelEngine !== null) {
      await runAdaptiveForge(file, false, { engine: modelEngine });
    }
  };

  const handleOtherSideSelected = async (file: File | null | undefined) => {
    if (!file) return;
    if (imoIsValid) void saveVesselOtherSidePhoto(cleanImo, file, file.name);
    uploadToCompanyFleet(file, 'port');
    setOtherSideFile(file);
    setOtherSidePreviewUrl(URL.createObjectURL(file));
    if (photoFile && modelEngine !== null) {
      await runAdaptiveForge(photoFile, false, {
        otherSideFile: file,
        engine: modelEngine,
        ...(photoBowSide ? { bowSide: photoBowSide } : {}),
      });
    }
  };

  const handleModelEngine = async (engine: VesselModelEngine) => {
    setModelEngine(engine);
    if (photoFile) {
      await runAdaptiveForge(photoFile, false, { engine, ...(photoBowSide ? { bowSide: photoBowSide } : {}) });
    }
  };

  // The photo arrived before the size: build its model once all three numbers are in and a legacy engine was explicitly selected.
  const buildAwaitingPhotoRef = useRef<() => void>(() => {});
  buildAwaitingPhotoRef.current = () => {
    if (modelEngine !== null) void runAdaptiveForge(photoFile, false, { engine: modelEngine });
  };
  useEffect(() => {
    if (!photoAwaitingSize || !sizeKnown) return;
    const timer = setTimeout(() => buildAwaitingPhotoRef.current(), 1200);
    return () => clearTimeout(timer);
  }, [photoAwaitingSize, sizeKnown, loaMeters, beamMeters, draftMeters]);

  const handleCustomCadSelected = async (file: File | null | undefined) => {
    if (!file) return;
    if (!sizeKnown) {
      askForSize();
      return;
    }
    const imoNum = imoIsValid ? Number(cleanImo) : 9000007;
    setForging(true);
    setForgeError(null);
    setForgeProgressPct(45);
    setSealedEd25519Hex(null);
    try {
      const outcome = await ingestCustomCadGlb({
        file,
        imoNumber: imoNum,
        vesselName: vesselName.trim() || file.name.replace(/\.glb$/i, ''),
        companyId: activeCompany?.companyId ?? 'unassigned-draft',
        companyName: activeCompany?.legalName ?? 'CAELUS',
        hullArchetype,
        loaMeters,
        beamMeters,
        draftMeters,
        flipBowZ,
        brandColorHex: activeCompany?.brandColorHex ?? '#312E81',
      });
      setForgeProgressPct(100);
      setForgedOutcome(outcome);
      setForgeStatusMsg(
        tf('studio-forge-ready', {
          tris: outcome.triangleCount,
          kb: Math.max(1, Math.round(outcome.sizeBytes / 1024)),
          ms: outcome.generationMs,
        })
      );
    } catch {
      setForgeError(tf('studio-forge-error'));
    } finally {
      setForging(false);
    }
  };

  const handleToggleFlipBow = () => {
    // A photo model is rebuilt with the bow at the other end of the photo (shape and texture both
    // follow), instead of spinning a hull whose stem and transom would then be swapped.
    if (forgedOutcome?.mode === 'PHOTO_FORGED_NEURAL' && photoFile && photoBowSide && !forging) {
      void runAdaptiveForge(photoFile, false, { bowSide: photoBowSide === 'left' ? 'right' : 'left' });
      return;
    }
    const nextFlip = !flipBowZ;
    setFlipBowZ(nextFlip);
    if (forgedOutcome) {
      const usd = buildOpenUsdVesselPackage({
        imoNumber: cleanImo || '9000007',
        vesselName: vesselName.trim() || `IMO ${cleanImo || '9000007'}`,
        companyId: activeCompany?.companyId ?? 'unassigned-draft',
        companyName: activeCompany?.legalName ?? 'CAELUS',
        hullArchetype,
        loaMeters,
        beamMeters,
        draftMeters,
        ukcMeters: formalGate.effectiveUkcMeters,
        flipBowZ: nextFlip,
        brandColorHex: activeCompany?.brandColorHex ?? '#312E81',
        executionTier: forgedOutcome.executionTier,
        triangleCount: forgedOutcome.triangleCount,
        glbSha256: forgedOutcome.sha256,
        ed25519SignatureHex: sealedEd25519Hex,
        adaSparkGateVerified: formalGate.adaSparkGateVerified,
      });
      setForgedOutcome({
        ...forgedOutcome,
        flipBowZ: nextFlip,
        openUsdBytes: usd.bytes,
        openUsdUsda: usd.usdaText,
        openUsdSha256: usd.sha256,
        openUsdFilename: usd.filename,
        openUsdDownloadUrl: usd.downloadUrl,
      });
    }
  };

  // Listen to MapLibre AIS Drawer "Open in Fleet Studio (IMO)" deep-link events
  useEffect(() => {
    const onOpenImo = (ev: Event) => {
      const detail = (ev as CustomEvent<{ imo?: string }>).detail;
      if (detail?.imo) {
        setImoSearchQuery(detail.imo.replace(/\D/g, '').slice(0, 7));
      }
    };
    window.addEventListener('caelus:open-imo-fleet-studio', onOpenImo);
    return () => window.removeEventListener('caelus:open-imo-fleet-studio', onOpenImo);
  }, [activeCompany, hullArchetype, loaMeters, beamMeters, draftMeters]);

  const handleExportGlb = () => {
    if (!forgedOutcome) return;
    const targetImo = cleanImo || '0000000';
    triggerBinaryFileDownload(
      forgedOutcome.glbArrayBuffer,
      `IMO_${targetImo}_CAELUS.glb`,
      'model/gltf-binary'
    );
    onNotifySuccess?.(tf('fleet-glb-exported-toast', { imo: targetImo }));
  };

  const handleExportOpenUsd = async () => {
    if (!forgedOutcome) return;
    const targetImo = cleanImo || '0000000';
    // Prefer live daemon 64-byte aligned `.usdz` endpoint when connected
    if (carbonDaemonStore.getState().connected && targetImo.length === 7) {
      try {
        const resp = await fetch(`${CAELUS_DAEMON_ORIGIN}/api/fleet/models/${targetImo}.usdz`, {
          headers: resolveDaemonAuthHeaders(),
          cache: 'no-store',
        });
        if (resp.ok) {
          const buf = await resp.arrayBuffer();
          triggerBinaryFileDownload(buf, `IMO_${targetImo}_CAELUS_OpenUSD.usdz`, 'model/vnd.usdz+zip');
          onNotifySuccess?.(tf('fleet-usd-exported-toast', { imo: targetImo }));
          return;
        }
      } catch {
        // fallback to local 64B-aligned USDZ packer
      }
    }
    const usdzBytes = packOpenUsdUsdzPackage(
      daemonUsdaText || forgedOutcome.openUsdUsda,
      [{ path: 'geometry/hull.glb', bytes: new Uint8Array(forgedOutcome.glbArrayBuffer) }]
    );
    triggerBinaryFileDownload(
      usdzBytes,
      `IMO_${targetImo}_CAELUS_OpenUSD.usdz`,
      'model/vnd.usdz+zip'
    );
    onNotifySuccess?.(tf('fleet-usd-exported-toast', { imo: targetImo }));
  };

  const handleExportUsda = () => {
    const targetImo = cleanImo || '0000000';
    const text = daemonUsdaText || forgedOutcome?.openUsdUsda || '#usda 1.0\n';
    triggerBinaryFileDownload(
      new TextEncoder().encode(text),
      `IMO_${targetImo}_CAELUS_OpenUSD.usda`,
      'text/plain; charset=utf-8'
    );
  };

  const canSealVault = Boolean(activeCompany && imoIsValid && sizeKnown && forgedOutcome && vesselName.trim().length >= 2);

  // What the disabled seal button is waiting for. An untouched page lists nothing.
  const sealStarted = Boolean(vesselName.trim() || cleanImo || forgedOutcome);
  const sealMissing = !sealStarted
    ? []
    : [
        !activeCompany && tf('fleet-seal-missing-company'),
        vesselName.trim().length < 2 && tf('fleet-seal-missing-name'),
        !imoIsValid && tf('fleet-seal-missing-imo'),
        // the size request above the buttons already says this one
        !sizeKnown && !sizeAsked && tf('fleet-seal-missing-size'),
        !forgedOutcome && !forging && tf('fleet-seal-missing-model'),
      ].filter((item): item is string => Boolean(item));

  const handleSealToVault = async (): Promise<VerifiedImoVessel | null> => {
    if (!activeCompany || !imoIsValid || !sizeKnown || !forgedOutcome || vesselName.trim().length < 2) {
      setForgeError(tf('fleet-seal-validation-err'));
      return null;
    }
    setForgeError(null);
    const { record, verifiedVessel } = await fleetVaultStore.sealVesselToVault({
      company: activeCompany,
      imo: cleanImo,
      name: vesselName.trim(),
      mmsi: mmsiInput,
      flag: flagInput,
      classificationSociety: classSociety,
      hullArchetype,
      shipTypeText: hullChoice ? undefined : null,
      loaMeters,
      beamMeters,
      draftMeters,
      serviceSpeedKnots,
      paxCapacity,
      carCapacity,
      flipBowZ,
      glbSourceMode: forgedOutcome.mode,
      photoAssetSha256: forgedOutcome.photoAssetSha256,
      glbArrayBuffer: forgedOutcome.glbArrayBuffer,
      glbSha256: forgedOutcome.sha256,
      openUsdUsda: forgedOutcome.openUsdUsda,
      openUsdSha256: forgedOutcome.openUsdSha256,
      executionTier: forgedOutcome.executionTier,
      triangleCount: forgedOutcome.triangleCount,
      generationMs: forgedOutcome.generationMs,
      adaSparkGateVerified: formalGate.adaSparkGateVerified,
      photoPreviewDataUrl: photoPreviewUrl,
    });
    setSealedEd25519Hex(record.ed25519SignatureHex);
    onVesselSealed?.(verifiedVessel);
    onNotifySuccess?.(
      tf('fleet-vault-sealed-toast', { name: record.name, imo: record.imo })
    );
    return verifiedVessel;
  };

  const handleLoadSealedVessel = (rec: SealedFleetVesselRecord) => {
    setVesselName(rec.name);
    setImoInput(rec.imo);
    setMmsiInput(rec.mmsi);
    applySealedParticulars(rec);
    setClassSociety(rec.classificationSociety);
    setServiceSpeedKnots(rec.serviceSpeedKnots);
    setPaxCapacity(rec.paxCapacity);
    setCarCapacity(rec.carCapacity);
    setFlipBowZ(rec.flipBowZ);
    setPhotoPreviewUrl(rec.photoPreviewDataUrl);
    setSealedEd25519Hex(rec.ed25519SignatureHex);
    fleetVaultStore.setActiveCompany(rec.companyId);

    const cachedBytes = fleetVaultStore.getCachedGlbBytes(rec.imo);
    if (cachedBytes) {
      const usd = buildOpenUsdVesselPackage({
        imoNumber: rec.imo,
        vesselName: rec.name,
        companyId: rec.companyId,
        companyName: rec.companyLegalName,
        hullArchetype: rec.hullArchetype,
        loaMeters: rec.loaMeters,
        beamMeters: rec.beamMeters,
        draftMeters: rec.draftMeters,
        ukcMeters: formalGate.effectiveUkcMeters,
        flipBowZ: rec.flipBowZ,
        brandColorHex: rec.brandColorHex,
        executionTier: rec.executionTier,
        triangleCount: rec.triangleCount,
        glbSha256: rec.glbSha256,
        ed25519SignatureHex: rec.ed25519SignatureHex,
        adaSparkGateVerified: rec.adaSparkGateVerified,
      });
      setForgedOutcome({
        glbArrayBuffer: cachedBytes.slice().buffer,
        openUsdDownloadUrl: usd.downloadUrl,
        executionTier: rec.executionTier,
        triangleCount: rec.triangleCount,
        sizeBytes: cachedBytes.byteLength,
        generationMs: rec.generationMs,
        sha256: rec.glbSha256,
        adaSparkGateVerified: rec.adaSparkGateVerified,
        mode: rec.glbSourceMode ?? 'PARAMETRIC_PURE',
        photoAssetSha256: rec.photoAssetSha256 ?? null,
        openUsdBytes: usd.bytes,
        openUsdUsda: usd.usdaText,
        openUsdSha256: usd.sha256,
        openUsdFilename: usd.filename,
        source: 'LOCAL_OFFLINE_CPU',
        nativeAdaSparkLinked: false,
        flipBowZ: rec.flipBowZ,
      });
    }
    onSelectVaultedVessel?.(sealedRecordToVerifiedImoVessel(rec));
  };

  // Task 11 PR 4: When landing on Fleet Studio straight after 30-second IMO onboarding,
  // auto-load the newly sealed vessel + its forged in-browser 3D twin immediately.
  const autoHydratedImoRef = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedVessel || imoInput.trim().length > 0) return;
    if (autoHydratedImoRef.current === selectedVessel.imo) return;
    const rec = vault.vessels.find((v) => v.imo === selectedVessel.imo);
    if (!rec) return;
    autoHydratedImoRef.current = rec.imo;
    handleLoadSealedVessel(rec);
  }, [selectedVessel, vault.vessels, imoInput]);

  return (
    <div
      data-testid="fleet-studio-view"
      className="caelus-fleet-studio-shell"
    >
      {/* Left Panel: 460px Fixed Scrollable Column + Sticky Footer */}
      <aside
        data-testid="fleet-studio-left-panel"
        className="caelus-fleet-studio-left"
      >
        <div className="caelus-fleet-studio-left-scroll">
          {oceanIntroEnabled && (
            <div style={{ marginBottom: '10px' }}>
              <LivingMaritimeCover
                variant="fleet-studio"
                locale={locale}
                heightPx={156}
                liveBadgeText={
                  fleetRoster.length > 0
                    ? `${fleetRoster.length} IMO`
                    : null
                }
              />
            </div>
          )}
          {/* Studio Title + Active Execution Tier Pill */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              paddingBottom: '8px',
              borderBottom: '1px solid var(--caelus-border-subtle)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
              <Ship size={16} color="var(--caelus-accent-cyan)" />
              <h2
                style={{
                  margin: 0,
                  fontSize: '14px',
                  fontWeight: 700,
                  color: '#F8FAFC',
                  letterSpacing: '-0.01em',
                }}
              >
                {tf('fleet-studio-title')}
              </h2>
            </div>
            <span
              data-testid="fleet-left-tier-badge"
              className="caelus-telemetry-num"
              style={{
                fontSize: '12px',
                fontWeight: 700,
                padding: '3px 7px',
                borderRadius: '4px',
                border: '1px solid var(--caelus-border-strong)',
                background: 'rgba(11, 20, 38, 0.84)',
                color: activeExecutionTier === 'NVIDIA_TENSORRT_FP16' ? '#34D399' : '#38BDF8',
              }}
            >
              {activeExecutionTier === 'NVIDIA_TENSORRT_FP16'
                ? tf('studio-tier-tensorrt')
                : tf('studio-tier-cpu')}
            </span>
          </div>

          {/* Empty-Start Banner OR Sealed Fleet Vault Chips */}
          {vault.vessels.length === 0 ? (
            <div
              data-testid="fleet-empty-state-banner"
              style={{
                padding: '10px 12px',
                borderRadius: '6px',
                border: '1px dashed var(--caelus-border-strong)',
                background: 'rgba(11, 20, 38, 0.72)',
                color: 'var(--caelus-ink-secondary)',
                fontSize: '12px',
                lineHeight: 1.5,
              }}
            >
              {tf('fleet-empty-state')}
            </div>
          ) : (
            <div
              data-testid="fleet-vaulted-list"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                padding: '10px',
                borderRadius: '6px',
                border: '1px solid var(--caelus-border-subtle)',
                background: 'rgba(11, 20, 38, 0.72)',
              }}
            >
              <span className="caelus-label-xs">
                {tf('fleet-vaulted-heading', { count: vault.vessels.length })}
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {vault.vessels.map((v) => (
                  <button
                    key={v.imo}
                    type="button"
                    data-testid={`vaulted-vessel-chip-${v.imo}`}
                    className="caelus-btn-ghost"
                    onClick={() => handleLoadSealedVessel(v)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '4px 9px',
                      fontSize: '12px',
                      borderLeft: `3px solid ${v.brandColorHex}`,
                    }}
                  >
                    <ShieldCheck size={11} color="#34D399" />
                    <span>{v.name}</span>
                    <span className="caelus-telemetry-num" style={{ color: 'var(--caelus-ink-muted)' }}>
                      {v.imo}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {newMenuEnabled && (
            <CanonicalShipPageCard
              ship={canonicalShipSummary}
              ownFleetCount={vault.vessels.length}
              destinationUnlocode={destinationUnlocode}
              destinationName={destinationName}
              deckLogCount={deckLogCount}
              pendingCoreShipQuery={pendingCoreShipQuery}
              onFocusTwinStage={() => {
                setOpenStage(4);
                if (typeof document !== 'undefined') {
                  document
                    .querySelector('.caelus-fleet-studio-room')
                    ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }
              }}
              onStartVoyage={onStartVoyageFromShip}
              onAskCore={onAskCore}
              onShipOnboarded={(vessel, elapsedMs) => {
                const rec = fleetVaultStore.getState().vessels.find((v) => v.imo === vessel.imo);
                if (rec) {
                  autoHydratedImoRef.current = rec.imo;
                  handleLoadSealedVessel(rec);
                }
                onShipOnboarded?.(vessel, elapsedMs);
              }}
            />
          )}

          <VesselPassport
            name={vesselName}
            empty={stageCopy.noVessel}
            imo={imoIsValid ? cleanImo : ''}
            facts={[
              officialIdentity?.flagIso2 ?? '',
              loaMeters && beamMeters && imoIsValid ? `${loaMeters} × ${beamMeters} m` : '',
              officialIdentity?.buildYear ? String(officialIdentity.buildYear) : '',
            ].filter(Boolean)}
            photoUrl={photoPreviewUrl}
            chips={[
              ...(officialIdentity && overallDimProvenance === 'official'
                ? [{ text: `${stageCopy.chipOfficial}: ${officialIdentity.sources.map((x) => x.id).join(' + ')}`, tone: 'verified' as const }]
                : sizeKnown
                  ? [{ text: overallDimProvenance === 'manual' ? stageCopy.provManual : stageCopy.provUnknown, tone: 'manual' as const }]
                  : []),
              ...(photoFile ? [{ text: photoSavedFor ? stageCopy.chipPhotoSaved : stageCopy.chipPhoto, tone: 'verified' as const }] : []),
            ]}
          />
          <StagePlan label={stageCopy.planLabel}>

          <StageCard
            index={1}
            title={stageCopy.t1}
            summary={activeCompany?.legalName ?? null}
            status={stageStatus[0]}
            open={openStage === 1}
            onToggle={() => toggleStage(1)}
          >
          <CompanyWorkspace fleetShips={registryFleet} onActiveCompanyChange={handleActiveCompanyChange} onNotify={onNotifySuccess} />

          </StageCard>

          <StageCard
            index={2}
            title={stageCopy.t2}
            summary={imoIsValid ? `IMO ${cleanImo} · ${vesselName}` : null}
            status={stageStatus[1]}
            open={openStage === 2}
            onToggle={() => toggleStage(2)}
          >
          {companyCtx && (
            <FleetRegistry
              companyId={companyCtx.company.id}
              role={companyCtx.role}
              selectedShipId={registryShip?.id ?? null}
              onSelectShip={(sel) => void handleOpenRegistryShip(sel)}
              onFleetChanged={setRegistryFleet}
            />
          )}
          <section
            data-testid="fleet-imo-search-bar"
            className="caelus-panel"
            style={{
              padding: '12px',
              background: '#05080F',
              border: '1px solid #222222',
              borderRadius: '0px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <span className="caelus-label-xs">{hCopy.heading}</span>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                type="text"
                inputMode="numeric"
                maxLength={7}
                data-testid="fleet-imo-search-input"
                className="caelus-input caelus-telemetry-num"
                value={imoSearchQuery}
                onChange={(e) => setImoSearchQuery(e.target.value.replace(/\D/g, '').slice(0, 7))}
                placeholder={hCopy.placeholder}
                style={{ flex: 1, fontSize: '12px', borderRadius: '0px' }}
              />
              <button
                type="button"
                data-testid="fleet-imo-harvest-btn"
                disabled={forging || !imoIsValid}
                onClick={() => void handleManualImoForge()}
                className="caelus-btn-primary"
                style={{ padding: '6px 12px', fontSize: '12px', fontWeight: 700, borderRadius: '0px', whiteSpace: 'nowrap' }}
              >
                {forging ? hCopy.searchingBtn : hCopy.forgeBtn}
              </button>
            </div>
            <input
              type="url"
              data-testid="fleet-photo-url-fallback-input"
              className="caelus-input"
              value={photoUrlFallback}
              onChange={(e) => setPhotoUrlFallback(e.target.value)}
              placeholder={hCopy.photoUrlPlaceholder}
              style={{ fontSize: '12px', borderRadius: '0px' }}
            />
            {identityState === 'found' && officialIdentity && (
              <div
                data-testid="fleet-imo-official-identity"
                className="caelus-telemetry-num"
                style={{ fontSize: '12px', color: '#D4D4D4', border: '1px solid #262626', padding: '6px 8px' }}
              >
                <div style={{ color: '#34D399', fontWeight: 700 }}>
                  {hCopy.identityTitle} · {officialIdentity.sources.map((x) => x.id).join(' + ')}
                </div>
                <div>
                  {[
                    officialIdentity.name,
                    officialIdentity.flagIso2,
                    officialIdentity.mmsi ? `MMSI ${officialIdentity.mmsi}` : null,
                    officialIdentity.loaMm ? `${Math.round(officialIdentity.loaMm / 100) / 10} m` : null,
                    officialIdentity.beamMm ? `${Math.round(officialIdentity.beamMm / 100) / 10} m` : null,
                    officialIdentity.buildYear,
                    officialIdentity.builder,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
            )}
            {identityState === 'none' && (
              <div data-testid="fleet-imo-identity-none" style={{ fontSize: '12px', color: '#A3A3A3' }}>
                {hCopy.identityNone}
              </div>
            )}
            {photoSavedFor && photoSavedFor === imoSearchQuery && (
              <div data-testid="fleet-photo-saved" style={{ fontSize: '12px', color: '#34D399' }}>
                {hCopy.photoSaved}
              </div>
            )}
            {harvestError && (
              <div data-testid="fleet-imo-harvest-error" style={{ fontSize: '12px', color: '#F87171' }}>
                {harvestError}
              </div>
            )}
            {harvestStages.length > 0 && (
              <div
                data-testid="fleet-imo-pipeline-stages"
                style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '2px' }}
              >
                {harvestStages.map((st) => (
                  <div
                    key={st.stage_id}
                    data-testid={`fleet-stage-${st.stage_index}`}
                    className="caelus-telemetry-num"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '2px',
                      padding: '5px 8px',
                      background: 'var(--caelus-canvas)',
                      border: `1px solid ${st.status === 'DONE' ? '#10B981' : '#333333'}`,
                      fontSize: '12px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#FFFFFF', fontWeight: 700 }}>
                      <span>{localizeImoStageLabel(st.stage_id, st.label_tr, locale)}</span>
                      <span style={{ color: st.status === 'DONE' ? '#34D399' : '#FBBF24' }}>{st.status}</span>
                    </div>
                    <div style={{ fontSize: '12px', color: '#94A3B8' }}>
                      {`${localizeImoStageLabel(st.stage_id, st.detail, locale)}${st.sha256 ? ` · SHA-256:${st.sha256.slice(0, 12)}` : ''}`}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {harvestReport && (
              <div
                data-testid="fleet-imo-harvest-provenance"
                className="caelus-telemetry-num"
                style={{
                  padding: '6px 8px',
                  background: '#00205B',
                  border: '1px solid #38BDF8',
                  color: '#FFFFFF',
                  fontSize: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px',
                }}
              >
                <div>{`${hCopy.ed25519Ok} (${harvestReport.ed25519_verified ? 'OK' : 'PENDING'})`}</div>
                <div>{`SRC: ${harvestReport.photo_source} · ${harvestReport.photo_captured_at.slice(0, 19)}`}</div>
                <div>{`USDZ SHA-256: ${harvestReport.usdz_sha256.slice(0, 18)} · NODES: ${harvestReport.cutaway_nodes.join(', ')}`}</div>
              </div>
            )}
          </section>

          {/* 3. Structured 2-Column Vessel Technical Form */}
          <section
            data-testid="fleet-vessel-form-section"
            className="caelus-panel"
            style={{
              padding: '12px',
              background: 'var(--caelus-surface)',
              borderColor: 'var(--caelus-border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <span className="caelus-label-xs">{tf('fleet-form-heading')}</span>

            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '8px' }}>
              <label style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span className="caelus-label-xs">{tf('fleet-field-vessel-name')}</span>
                <input
                  type="text"
                  data-testid="fleet-vessel-name-input"
                  className="caelus-input"
                  value={vesselName}
                  onChange={(e) => setVesselName(e.target.value)}
                  placeholder={t('ui.sampleVesselNamePh')}
                  style={{ fontSize: '12px' }}
                />
              </label>

              {/* IMO with Live Modulo-10 Check-Digit Indicator */}
              <label style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                  <span className="caelus-label-xs">{tf('fleet-field-imo')}</span>
                  {cleanImo.length > 0 && (
                    <span
                      data-testid="fleet-imo-mod10-badge"
                      data-valid={imoIsValid ? 'true' : 'false'}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontSize: '12px',
                        fontWeight: 700,
                        color: imoIsValid ? '#34D399' : '#F87171',
                      }}
                    >
                      {imoIsValid ? <CheckCircle2 size={11} /> : <AlertCircle size={11} />}
                      <span>{imoIsValid ? tf('fleet-imo-valid') : tf('fleet-imo-invalid')}</span>
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={7}
                  data-testid="fleet-imo-input"
                  className="caelus-input caelus-telemetry-num"
                  value={imoInput}
                  onChange={(e) => setImoInput(e.target.value.replace(/\D/g, '').slice(0, 7))}
                  placeholder="9074729"
                  style={{ fontSize: '12.5px', fontWeight: 600 }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span className="caelus-label-xs">{tf('fleet-field-mmsi')}</span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={9}
                  data-testid="fleet-mmsi-input"
                  className="caelus-input caelus-telemetry-num"
                  value={mmsiInput}
                  onChange={(e) => setMmsiInput(e.target.value.replace(/\D/g, '').slice(0, 9))}
                  placeholder="271044510"
                  style={{ fontSize: '12px' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span className="caelus-label-xs">{tf('fleet-field-flag')}</span>
                <input
                  type="text"
                  maxLength={3}
                  data-testid="fleet-flag-input"
                  className="caelus-input caelus-telemetry-num"
                  value={flagInput}
                  onChange={(e) => setFlagInput(e.target.value.toUpperCase().slice(0, 3))}
                  placeholder={t('ui.sampleFlagPh')}
                  style={{ fontSize: '12px' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span className="caelus-label-xs">{tf('fleet-field-class-society')}</span>
                <select
                  data-testid="fleet-class-select"
                  className="caelus-input"
                  value={classSociety ?? ''}
                  onChange={(e) => setClassSociety((e.target.value || null) as ClassificationSocietyId | null)}
                  style={{ fontSize: '12px', height: '32px', padding: '0 8px' }}
                >
                  <option value="">—</option>
                  {CLASS_SOCIETIES.map((soc) => (
                    <option key={soc} value={soc}>
                      {soc.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span className="caelus-label-xs">{tf('fleet-field-archetype')}</span>
                <select
                  data-testid="fleet-archetype-select"
                  className="caelus-input"
                  value={hullChoice ?? ''}
                  onChange={(e) => setHullChoice((e.target.value || null) as HullArchetype | null)}
                  style={{ fontSize: '12px', height: '32px', padding: '0 8px' }}
                >
                  <option value="">—</option>
                  {ARCHETYPE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {tf(opt.key)}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span className="caelus-label-xs">{tf('fleet-field-loa')}</span>
                <input
                  type="number"
                  step="0.1"
                  min={10}
                  max={460}
                  data-testid="fleet-loa-input"
                  className="caelus-input caelus-telemetry-num"
                  value={loaMeters || ''}
                  placeholder="—"
                  onChange={(e) => {
                    const v = Number(e.target.value) || 0;
                    setLoaMeters(v);
                    setDimSources((prev) => ({ ...prev, loa: v > 0 ? 'manual' : 'unknown' }));
                  }}
                  style={{ fontSize: '12px' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span className="caelus-label-xs">{tf('fleet-field-beam')}</span>
                <input
                  type="number"
                  step="0.1"
                  min={3}
                  max={75}
                  data-testid="fleet-beam-input"
                  className="caelus-input caelus-telemetry-num"
                  value={beamMeters || ''}
                  placeholder="—"
                  onChange={(e) => {
                    const v = Number(e.target.value) || 0;
                    setBeamMeters(v);
                    setDimSources((prev) => ({ ...prev, beam: v > 0 ? 'manual' : 'unknown' }));
                  }}
                  style={{ fontSize: '12px' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span className="caelus-label-xs">{tf('fleet-field-draft')}</span>
                <input
                  type="number"
                  step="0.05"
                  min={0.5}
                  max={30}
                  data-testid="fleet-draft-input"
                  className="caelus-input caelus-telemetry-num"
                  value={draftMeters || ''}
                  placeholder="—"
                  onChange={(e) => {
                    const v = Number(e.target.value) || 0;
                    setDraftMeters(v);
                    setDimSources((prev) => ({ ...prev, draft: v > 0 ? 'manual' : 'unknown' }));
                  }}
                  style={{ fontSize: '12px' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span className="caelus-label-xs">{tf('fleet-field-speed')}</span>
                <input
                  type="number"
                  step="0.5"
                  min={4}
                  max={60}
                  data-testid="fleet-speed-input"
                  className="caelus-input caelus-telemetry-num"
                  value={serviceSpeedKnots || ''}
                  placeholder="—"
                  onChange={(e) => setServiceSpeedKnots(Number(e.target.value) || 0)}
                  style={{ fontSize: '12px' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span className="caelus-label-xs">{tf('fleet-field-pax')}</span>
                <input
                  type="number"
                  step="10"
                  min={0}
                  max={5000}
                  data-testid="fleet-pax-input"
                  className="caelus-input caelus-telemetry-num"
                  value={paxCapacity || ''}
                  placeholder="—"
                  onChange={(e) => setPaxCapacity(Math.max(0, Number(e.target.value) || 0))}
                  style={{ fontSize: '12px' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span className="caelus-label-xs">{tf('fleet-field-cars')}</span>
                <input
                  type="number"
                  step="5"
                  min={0}
                  max={1200}
                  data-testid="fleet-cars-input"
                  className="caelus-input caelus-telemetry-num"
                  value={carCapacity}
                  onChange={(e) => setCarCapacity(Math.max(0, Number(e.target.value) || 0))}
                  style={{ fontSize: '12px' }}
                />
              </label>
            </div>
          </section>
          </StageCard>

          <StageCard
            index={3}
            title={stageCopy.t3}
            summary={photoFile ? photoFile.name : null}
            status={stageStatus[2]}
            open={openStage === 3}
            onToggle={() => toggleStage(3)}
          >
          {/* 2. Adaptive Photo-to-GLB / Custom CAD Dropzone */}
          <section
            data-testid="fleet-photo-dropzone-section"
            className="caelus-panel"
            style={{
              padding: '12px',
              background: 'var(--caelus-surface)',
              borderColor: 'var(--caelus-border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <button
                type="button"
                data-testid="studio-tab-photo-forge"
                className={dropMode === 'photo' ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
                onClick={() => setDropMode('photo')}
                style={{ padding: '4px 10px', fontSize: '12px' }}
              >
                {tf('studio-tab-photo-forge')}
              </button>
              <button
                type="button"
                data-testid="studio-tab-custom-cad"
                className={dropMode === 'cad' ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
                onClick={() => setDropMode('cad')}
                style={{ padding: '4px 10px', fontSize: '12px' }}
              >
                {tf('studio-tab-custom-cad')}
              </button>
            </div>

            {dropMode === 'photo' ? (
              <>
              <div
                data-testid="fleet-photo-dropzone"
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  void handlePhotoSelected(e.dataTransfer.files?.[0]);
                }}
                onClick={() => photoInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    photoInputRef.current?.click();
                  }
                }}
                style={{
                  border: `1px dashed ${dragOver ? '#38BDF8' : 'var(--caelus-border-strong)'}`,
                  borderRadius: '6px',
                  background: dragOver ? 'rgba(56, 189, 248, 0.14)' : 'rgba(11, 20, 38, 0.78)',
                  padding: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  cursor: 'pointer',
                }}
              >
                <input
                  ref={photoInputRef}
                  type="file"
                  data-testid="fleet-photo-file-input"
                  accept="image/png,image/jpeg,image/webp"
                  aria-label={tf('fleet-photo-dropzone')}
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    void handlePhotoSelected(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                {photoPreviewUrl ? (
                  <img
                    src={photoPreviewUrl}
                    alt={vesselName || 'Vessel profile'}
                    style={{
                      width: '72px',
                      height: '48px',
                      objectFit: 'cover',
                      borderRadius: '4px',
                      border: '1px solid var(--caelus-border-strong)',
                      flexShrink: 0,
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: '40px',
                      height: '40px',
                      borderRadius: '6px',
                      border: '1px solid var(--caelus-border-subtle)',
                      background: 'rgba(15, 25, 45, 0.85)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {forging ? (
                      <Loader2 size={16} color="#38BDF8" className="caelus-spin" />
                    ) : (
                      <Upload size={16} color="#38BDF8" />
                    )}
                  </div>
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: '#F8FAFC', lineHeight: 1.35 }}>
                    {tf('fleet-photo-dropzone')}
                  </div>
                  {forgeStatusMsg && (
                    <div
                      data-testid="fleet-forge-status-line"
                      className="caelus-telemetry-num"
                      style={{ fontSize: '12px', color: '#34D399', marginTop: '3px' }}
                    >
                      {forgeStatusMsg}
                    </div>
                  )}
                </div>
              </div>
              <div
                data-testid="fleet-photo-other-side"
                className="fleet-other-side"
                role="button"
                tabIndex={0}
                onClick={() => otherSideInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    otherSideInputRef.current?.click();
                  }
                }}
              >
                <input
                  ref={otherSideInputRef}
                  type="file"
                  data-testid="fleet-photo-other-side-input"
                  accept="image/png,image/jpeg,image/webp"
                  aria-label={stageCopy.otherSide}
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    void handleOtherSideSelected(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                {otherSidePreviewUrl ? (
                  <img src={otherSidePreviewUrl} alt={stageCopy.otherSide} className="fleet-other-side-thumb" />
                ) : (
                  <span className="fleet-other-side-thumb fleet-other-side-empty" aria-hidden="true">
                    <Upload size={13} color="#38BDF8" />
                  </span>
                )}
                <span className="fleet-other-side-text">
                  <span className="fleet-other-side-title">{stageCopy.otherSide}</span>
                  <span className="fleet-other-side-hint">{stageCopy.otherSideHint}</span>
                </span>
              </div>
              </>
            ) : (
              <div
                data-testid="fleet-cad-dropzone"
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  void handleCustomCadSelected(e.dataTransfer.files?.[0]);
                }}
                onClick={() => cadInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    cadInputRef.current?.click();
                  }
                }}
                style={{
                  border: `1px dashed ${dragOver ? '#38BDF8' : 'var(--caelus-border-strong)'}`,
                  borderRadius: '6px',
                  background: dragOver ? 'rgba(56, 189, 248, 0.14)' : 'rgba(11, 20, 38, 0.78)',
                  padding: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  cursor: 'pointer',
                }}
              >
                <input
                  ref={cadInputRef}
                  type="file"
                  data-testid="fleet-cad-file-input"
                  accept=".glb,model/gltf-binary"
                  aria-label={tf('studio-cad-dropzone')}
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    void handleCustomCadSelected(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <Box size={18} color="#38BDF8" />
                <span style={{ fontSize: '12px', fontWeight: 600, color: '#F8FAFC' }}>
                  {tf('studio-cad-dropzone')}
                </span>
              </div>
            )}

            {/* Calm Corporate Progress Bar */}
            {forging && (
              <div
                role="progressbar"
                aria-valuenow={forgeProgressPct}
                aria-valuemin={0}
                aria-valuemax={100}
                style={{
                  width: '100%',
                  height: '4px',
                  background: 'rgba(148, 179, 214, 0.16)',
                  borderRadius: '2px',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${forgeProgressPct}%`,
                    height: '100%',
                    background: '#38BDF8',
                    transition: 'width 160ms ease',
                  }}
                />
              </div>
            )}

            {forgeError && (
              <div
                data-testid="fleet-forge-error"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  color: '#F87171',
                  background: 'rgba(239, 68, 68, 0.14)',
                  border: '1px solid rgba(248, 113, 113, 0.4)',
                  borderRadius: '4px',
                  padding: '6px 8px',
                }}
              >
                <AlertCircle size={13} />
                <span>{forgeError}</span>
              </div>
            )}
          </section>

          </StageCard>

          <StageCard
            index={4}
            title={stageCopy.t4}
            summary={forgedOutcome ? `${forgedOutcome.triangleCount} △` : null}
            status={stageStatus[3]}
            open={openStage === 4}
            onToggle={() => toggleStage(4)}
          >
            <details
              data-testid="studio-other-ways"
              open={otherWaysOpen}
              onToggle={(e) => setOtherWaysOpen((e.currentTarget as HTMLDetailsElement).open)}
              style={{ marginBottom: '6px' }}
            >
              <summary style={{ cursor: 'pointer', fontSize: '12px', fontWeight: 700, color: '#CBD5E1', padding: '4px 0' }}>
                {stageCopy.otherWays}
              </summary>
              <p style={{ margin: '4px 0 6px', fontSize: '12px', color: '#94A3B8' }}>{stageCopy.otherWaysHint}</p>
              <div className="fleet-model-engine" role="group" aria-label={stageCopy.engineLabel} data-testid="fleet-model-engine">
                <span className="fleet-model-engine-label">{stageCopy.engineLabel}</span>
                {(['generative', 'depth', 'twin', 'photo'] as const).map((eng) => (
                  <button
                    key={eng}
                    type="button"
                    data-testid={`fleet-model-engine-${eng}`}
                    aria-pressed={modelEngine === eng}
                    className={`fleet-model-engine-btn${modelEngine === eng ? ' is-active' : ''}`}
                    disabled={forging}
                    onClick={() => void handleModelEngine(eng)}
                  >
                    {eng === 'generative' ? stageCopy.engineGenerative : eng === 'depth' ? stageCopy.engineDepth : eng === 'twin' ? stageCopy.engineTwin : stageCopy.enginePhoto}
                  </button>
                ))}
              </div>
              {modelEngine === 'generative' && (
                <p data-testid="fleet-model-generative-note" className="fleet-model-engine-note">{stageCopy.generativeNote}</p>
              )}
              {modelEngine === 'generative' && generativeFallback && !forging && (
                <p data-testid="fleet-model-generative-fallback" className="fleet-model-engine-note" style={{ color: '#FBBF24' }}>
                  {stageCopy.generativeFallback.replace('{why}', stageCopy.fallbackReasons[generativeFallback] ?? generativeFallback)}
                </p>
              )}
            </details>
            <div data-testid="fleet-stage-model-status" className="caelus-telemetry-num" style={{ fontSize: '12px', color: '#D4D4D4', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {forging ? (
                <span>{`${forgeProgressPct}%`}</span>
              ) : forgedOutcome ? (
                <>
                  <span style={{ color: '#34D399', fontWeight: 700 }}>{stageCopy.modelReady}</span>
                  <span>{`${forgedOutcome.triangleCount} △ · ${Math.max(1, Math.round(forgedOutcome.sizeBytes / 1024))} KB · ${forgedOutcome.mode}`}</span>
                  {ship3dProvenance && (
                    <div
                      data-testid="fleet-stage4-ship3d-provenance"
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '6px',
                        alignItems: 'center',
                        padding: '4px 6px',
                        borderRadius: '0px',
                        border: '1px solid rgba(148, 163, 184, 0.35)',
                        background: 'rgba(5, 8, 15, 0.72)',
                        fontSize: '11px',
                      }}
                    >
                      <strong style={{ color: ship3dProvenance.provenance === 'pixal3d' ? '#34D399' : ship3dProvenance.provenance === 'blender-base' ? '#38BDF8' : '#E2E8F0' }}>
                        {ship3dProvenance.provenance === 'in-browser' ? ship3dProvenance.engineLabel : ship3dProvenance.provenance}
                      </strong>
                      {ship3dProvenance.createdUtc && (
                        <span style={{ color: '#94A3B8' }}>{formatShip3dTimestampUtc(ship3dProvenance.createdUtc)}</span>
                      )}
                      {ship3dProvenance.rejectionReason && (
                        <span style={{ color: '#FBBF24' }}>{ship3dProvenance.rejectionReason}</span>
                      )}
                    </div>
                  )}
                  {modelEngine !== 'photo' && photoReading && photoReading.yawDeg !== 0 && (
                    <span data-testid="fleet-twin-photo-angle">
                      {stageCopy.photoAngle
                        .replace('{deg}', String(Math.abs(photoReading.yawDeg)))
                        .replace('{q}', photoReading.yawDeg > 0 ? stageCopy.quarterBow : stageCopy.quarterStern)}
                    </span>
                  )}
                  {modelEngine !== 'photo' && photoReading?.outlineUncertain && (
                    <span data-testid="fleet-twin-outline-warning" style={{ color: '#FBBF24' }}>{stageCopy.outlineWarn}</span>
                  )}
                  {modelEngine !== 'photo' && modelProvenance.length > 0 && (
                    <ul data-testid="fleet-twin-provenance" className="fleet-twin-provenance">
                      {Object.keys(stageCopy.parts)
                        .filter((part) => modelProvenance.some((pv) => pv.part === part))
                        .map((part) => (
                          <li key={part}>
                            <span className="fleet-twin-provenance-part">{stageCopy.parts[part]}</span>
                            <span className="fleet-twin-provenance-sources">
                              {(['official-record', 'photo-measured', 'naval-rule', 'ai-generated'] as const)
                                .filter((src) => modelProvenance.some((pv) => pv.part === part && pv.source === src))
                                .map((src) => {
                                  const effectiveKind =
                                    src !== 'official-record'
                                      ? src
                                      : overallDimProvenance === 'official'
                                        ? 'official-record'
                                        : overallDimProvenance === 'manual'
                                          ? 'manual-entry'
                                          : 'unverified-size';
                                  const label =
                                    effectiveKind === 'official-record'
                                      ? stageCopy.provOfficial
                                      : effectiveKind === 'manual-entry'
                                        ? stageCopy.provManual
                                        : effectiveKind === 'unverified-size'
                                          ? stageCopy.provUnknown
                                          : effectiveKind === 'photo-measured'
                                            ? stageCopy.provMeasured
                                            : effectiveKind === 'ai-generated'
                                              ? stageCopy.provGenerated
                                              : stageCopy.provRule;
                                  return (
                                    <span
                                      key={src}
                                      data-provenance-kind={effectiveKind}
                                      className={`fleet-twin-source fleet-twin-source--${effectiveKind}`}
                                      title={modelProvenance.filter((pv) => pv.part === part && pv.source === src).map((pv) => pv.detail).join('; ')}
                                    >
                                      {label}
                                    </span>
                                  );
                                })}
                            </span>
                          </li>
                        ))}
                    </ul>
                  )}
                </>
              ) : (
                <span style={{ color: '#A3A3A3' }}>{stageCopy.modelHint}</span>
              )}
            </div>
          </StageCard>

          <StageCard
            index={5}
            title={PORT_ENTRY_TITLE[locale] ?? PORT_ENTRY_TITLE.en}
            summary={null}
            status={imoIsValid ? 'active' : 'todo'}
            open={openStage === 5}
            onToggle={() => toggleStage(5)}
          >
            <PortEntryPanel
              imo={imoIsValid ? cleanImo : ''}
              defaultUnlocode={activeCompany?.homePortUnLocode ?? null}
              locale={locale}
              onSeaContext={setPanelSeaCtx}
            />
          </StageCard>
          </StagePlan>

        </div>

        {/* 4. Sticky Footer Action Bar */}
        <footer
          data-testid="fleet-studio-sticky-footer"
          className="caelus-fleet-studio-footer"
          style={{ flexWrap: 'wrap' }}
        >
          {sizeAsked && !sizeKnown && (
            <div
              role="alert"
              data-testid="fleet-size-required"
              style={{ flex: '1 0 100%', fontSize: '12px', lineHeight: 1.45, color: '#FBBF24' }}
            >
              {tf('fleet-size-required-err')}
            </div>
          )}
          {sealMissing.length > 0 && (
            <div
              id="fleet-seal-missing"
              role="status"
              data-testid="fleet-seal-missing"
              style={{ flex: '1 0 100%', fontSize: '12px', lineHeight: 1.45, color: '#D4D4D4' }}
            >
              {tf('fleet-seal-missing', { items: sealMissing.join(', ') })}
            </div>
          )}
          <button
            type="button"
            data-testid="fleet-btn-parametric-fallback"
            className="caelus-btn-ghost"
            disabled={forging}
            onClick={() => {
              void runAdaptiveForge(null, true);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '5px',
              padding: '8px 11px',
              fontSize: '12px',
              flex: '1 1 0',
            }}
          >
            <Sparkles size={13} />
            <span>{tf('fleet-btn-parametric-fallback')}</span>
          </button>

          <button
            type="button"
            data-testid="fleet-btn-seal-vault"
            className="caelus-btn-primary"
            disabled={!canSealVault || forging}
            aria-describedby={sealMissing.length > 0 ? 'fleet-seal-missing' : undefined}
            onClick={() => {
              void handleSealToVault();
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '5px',
              padding: '8px 12px',
              fontSize: '12px',
              flex: '1.2 1 0',
            }}
          >
            <ShieldCheck size={13} />
            <span>{tf('fleet-btn-seal-vault')}</span>
          </button>
        </footer>
      </aside>

      {/* Right Panel: Fluid 1fr Architectural White 3D `.GLB` / NVIDIA OpenUSD Preview Room */}
      <Suspense
        fallback={
          <section
            data-testid="fleet-studio-3d-room-loading"
            className="caelus-fleet-studio-room fs-room"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--text-secondary)',
              fontSize: '12px',
              letterSpacing: '0.08em',
            }}
          >
            {tf('status-loading-module')}
          </section>
        }
      >
      <FleetStudio3DRoomLazy
        oceanIntroEnabled={oceanIntroEnabled}
        photoYawDeg={modelEngine !== 'photo' ? photoReading?.yawDeg ?? 0 : 0}
        imo={cleanImo}
        vesselName={vesselName}
        companyName={activeCompany?.legalName}
        companyShortCode={activeCompany?.shortCode}
        companyLogoDataUrl={activeCompany?.logoDataUrl ?? null}
        hullArchetype={hullArchetype}
        loaMeters={loaMeters}
        beamMeters={beamMeters}
        draftMeters={draftMeters}
        officialDimsVerified={overallDimProvenance === 'official'}
        berthDepthKnown={knownBerthDepth !== null}
        brandColorHex={activeCompany?.brandColorHex ?? '#38BDF8'}
        flipBowZ={flipBowZ}
        glbBuffer={forgedOutcome?.glbArrayBuffer ?? null}
        glbSha256={forgedOutcome?.sha256 ?? ''}
        triangleCount={forgedOutcome?.triangleCount ?? 0}
        sizeBytes={forgedOutcome?.sizeBytes ?? 0}
        generationMs={forgedOutcome?.generationMs ?? 0}
        executionTier={activeExecutionTier}
        formalGate={formalGate}
        hasOpenUsd={Boolean(forgedOutcome?.openUsdBytes?.byteLength)}
        openUsdUsdaText={daemonUsdaText || forgedOutcome?.openUsdUsda || ''}
        ed25519Verified={Boolean(harvestReport?.ed25519_verified || sealedEd25519Hex)}
        forging={forging || harvestingImo}
        seaContext={twinSeaCtx}
        onToggleFlipBow={handleToggleFlipBow}
        onExportGlb={handleExportGlb}
        onExportOpenUsd={() => {
          void handleExportOpenUsd();
        }}
        onExportUsda={handleExportUsda}
        fleetShips={fleetRoster}
        vaultRecords={vault.vessels}
        ship3dProvenance={ship3dProvenance}
        onOpenFleetShip={(ship) => {
          if (ship.companyRef && companyCtx) {
            const { companyId, shipId } = ship.companyRef;
            void companyApi
              .ship(companyId, shipId)
              .then(({ ship: row }) => loadRegistryShipSelection(companyId, row))
              .then((sel) => handleOpenRegistryShip(sel))
              .catch(() => undefined);
            return;
          }
          const rec = vault.vessels.find((v) => v.imo === ship.imo);
          if (rec) handleLoadSealedVessel(rec);
        }}
        onOpenOnGlobe={
          onOpenOnGlobe && cleanImo && (forgedOutcome || vault.vessels.some((v) => v.imo === cleanImo))
            ? () => {
                void (async () => {
                  const existing = vault.vessels.find((v) => v.imo === cleanImo);
                  if (existing) {
                    onOpenOnGlobe(sealedRecordToVerifiedImoVessel(existing));
                    return;
                  }
                  const sealed = await handleSealToVault();
                  if (sealed) {
                    onOpenOnGlobe(sealed);
                  }
                })();
              }
            : undefined
        }
      />
      </Suspense>
    </div>
  );
};
