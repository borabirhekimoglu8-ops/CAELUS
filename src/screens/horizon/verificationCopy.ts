/** Words of the Verification & SBOM page (K5.26), in the app's first four languages. */
import type { CaelusLocale } from '../../i18n';

export interface VerificationCopy {
  readonly titleVerified: string;
  readonly titleUnverified: string;
  readonly leadVerified: string;
  readonly leadUnverified: string;
  readonly refresh: string;
  readonly refreshing: string;
  readonly unverified: string;
  readonly verified: string;
  readonly loading: string;
  readonly formalHeading: string;
  readonly formalNote: string;
  readonly sparkLabel: string;
  readonly leanLabel: string;
  readonly v7LockLabel: string;
  readonly v7LockEdgeNote: string;
  readonly proofShaLabel: string;
  readonly gatesHeading: string;
  readonly gatePass: string;
  readonly gateBlock: string;
  readonly cryptoHeading: string;
  readonly cryptoNote: string;
  readonly runSelfTest: string;
  readonly runningSelfTest: string;
  readonly mlKemLabel: string;
  readonly hybridLabel: string;
  readonly ed25519Label: string;
  readonly selfTestPass: string;
  readonly selfTestFail: string;
  readonly sbomHeading: string;
  readonly sbomNote: string;
  readonly sbomFilterLabel: string;
  readonly sbomFilterPlaceholder: string;
  readonly allEcosystems: string;
  readonly downloadCdx: string;
  readonly downloadSig: string;
  readonly componentsLabel: string;
  readonly copyleftLabel: string;
  readonly signatureLabel: string;
  readonly serialLabel: string;
  readonly spineHeading: string;
  readonly spineNote: string;
  readonly endpointActive: string;
  readonly endpointIdle: string;
}

const tr: VerificationCopy = {
  titleVerified: 'Güvenlik kanıtları ve imzalı envanter doğrulandı',
  titleUnverified: 'Yerel biçimsel kanıtlar doğrulanmadı',
  leadVerified: 'Yerel motor bağlı; Ada SPARK 2014 ve Lean 4 kapıları canlı doğrulandı.',
  leadUnverified: 'Sabit kenar özetleri kanıt sayılmaz. Yerel motor bağlı değilken biçimsel güvenlik kilidi "doğrulanmadı" olarak gösterilir.',
  refresh: 'Canlı yeniden kontrol et',
  refreshing: 'Kontrol ediliyor…',
  unverified: 'doğrulanmadı',
  verified: 'doğrulandı',
  loading: 'Doğrulama verisi okunuyor…',
  formalHeading: 'Biçimsel güvenlik kanıtları',
  formalNote: 'Ada SPARK 2014, Lean 4 ve Çekirdek v7 kilit durumu.',
  sparkLabel: 'Ada SPARK 2014 (yerel)',
  leanLabel: 'Lean 4 KernelGate',
  v7LockLabel: 'Çekirdek v7 kilit özeti',
  v7LockEdgeNote: 'Sabit kenar özeti — yerel SPARK/Lean4 kanıtı bağlı değil',
  proofShaLabel: 'Kanıt SHA-256',
  gatesHeading: '6 denizcilik güvenlik kapısı',
  gatePass: 'GEÇTİ',
  gateBlock: 'ENGELLENDİ',
  cryptoHeading: 'Kasa kriptografisi',
  cryptoNote: 'NIST FIPS 203 ML-KEM-768, X25519 ve Ed25519 canlı öz-testi.',
  runSelfTest: 'Canlı kripto testini çalıştır',
  runningSelfTest: 'Test çalışıyor…',
  mlKemLabel: 'ML-KEM-768 (FIPS 203)',
  hybridLabel: 'X25519 hibrit',
  ed25519Label: 'Ed25519 imza',
  selfTestPass: 'Kripto öz-testi geçti',
  selfTestFail: 'Kripto öz-testi başarısız',
  sbomHeading: 'Yazılım envanteri (CycloneDX 1.5 SBOM)',
  sbomNote: 'npm, Cargo, Ada SPARK ve Lean 4 bağımlılıkları ile Ed25519 imzası.',
  sbomFilterLabel: 'Bileşen veya lisans ara',
  sbomFilterPlaceholder: 'Örn. libcrux, maplibre, MIT',
  allEcosystems: 'Tümü',
  downloadCdx: '.cdx.json indir',
  downloadSig: '.sig indir',
  componentsLabel: 'Bileşen ve bağımlılık',
  copyleftLabel: 'GPL / AGPL sayısı',
  signatureLabel: 'Ed25519 SBOM imzası',
  serialLabel: 'Seri numarası (RFC 4122)',
  spineHeading: 'Yerel istasyon uçları',
  spineNote: 'caelus_daemon üzerindeki 7 uç noktasının anlık durumu.',
  endpointActive: 'bağlı',
  endpointIdle: 'bağlı değil',
};

const en: VerificationCopy = {
  titleVerified: 'Safety proofs and signed inventory verified',
  titleUnverified: 'Local formal proofs unverified',
  leadVerified: 'Local engine connected; Ada SPARK 2014 and Lean 4 gates are verified live.',
  leadUnverified: 'Fixed edge lock hashes are never treated as verified proof. Until the local native engine is connected, formal locks read "unverified".',
  refresh: 'Refresh live check',
  refreshing: 'Checking…',
  unverified: 'unverified',
  verified: 'verified',
  loading: 'Loading verification telemetry…',
  formalHeading: 'Formal safety proofs',
  formalNote: 'Ada SPARK 2014, Lean 4 and Core v7 lock state.',
  sparkLabel: 'Ada SPARK 2014 (native)',
  leanLabel: 'Lean 4 KernelGate',
  v7LockLabel: 'Core v7 kernel lock',
  v7LockEdgeNote: 'Fixed edge hash — no live native SPARK/Lean4 proof',
  proofShaLabel: 'Proof SHA-256',
  gatesHeading: '6 maritime safety gates',
  gatePass: 'PASS',
  gateBlock: 'BLOCK',
  cryptoHeading: 'Vault cryptography',
  cryptoNote: 'Live NIST FIPS 203 ML-KEM-768, X25519 and Ed25519 self-test.',
  runSelfTest: 'Run live crypto self-test',
  runningSelfTest: 'Running self-test…',
  mlKemLabel: 'ML-KEM-768 (FIPS 203)',
  hybridLabel: 'X25519 hybrid',
  ed25519Label: 'Ed25519 signature',
  selfTestPass: 'Crypto self-test passed',
  selfTestFail: 'Crypto self-test failed',
  sbomHeading: 'Software inventory (CycloneDX 1.5 SBOM)',
  sbomNote: 'npm, Cargo, Ada SPARK and Lean 4 dependencies with Ed25519 signature.',
  sbomFilterLabel: 'Filter component or licence',
  sbomFilterPlaceholder: 'e.g. libcrux, maplibre, MIT',
  allEcosystems: 'All',
  downloadCdx: 'Download .cdx.json',
  downloadSig: 'Download .sig',
  componentsLabel: 'Components and dependencies',
  copyleftLabel: 'GPL / AGPL count',
  signatureLabel: 'Ed25519 SBOM signature',
  serialLabel: 'Serial number (RFC 4122)',
  spineHeading: 'Local station endpoints',
  spineNote: 'Live state of the 7 endpoints on caelus_daemon.',
  endpointActive: 'connected',
  endpointIdle: 'not connected',
};

const el: VerificationCopy = {
  titleVerified: 'Οι αποδείξεις ασφαλείας και το SBOM επαληθεύτηκαν',
  titleUnverified: 'Οι τοπικές τυπικές αποδείξεις είναι ανεπιβεβαίωτες',
  leadVerified: 'Η τοπική μηχανή είναι συνδεδεμένη· οι πύλες Ada SPARK 2014 και Lean 4 επαληθεύτηκαν ζωντανά.',
  leadUnverified: 'Οι σταθερές συνόψεις άκρου δεν θεωρούνται ζωντανή απόδειξη. Χωρίς τοπική μηχανή το κλείδωμα εμφανίζεται ως «ανεπιβεβαίωτο».',
  refresh: 'Ζωντανή ανανέωση',
  refreshing: 'Έλεγχος…',
  unverified: 'ανεπιβεβαίωτο',
  verified: 'επαληθευμένο',
  loading: 'Φόρτωση δεδομένων επαλήθευσης…',
  formalHeading: 'Τυπικές αποδείξεις ασφαλείας',
  formalNote: 'Κατάσταση Ada SPARK 2014, Lean 4 και κλειδώματος v7.',
  sparkLabel: 'Ada SPARK 2014 (εγγενές)',
  leanLabel: 'Lean 4 KernelGate',
  v7LockLabel: 'Κλείδωμα πυρήνα v7',
  v7LockEdgeNote: 'Σταθερή σύνοψη άκρου — χωρίς ζωντανή απόδειξη SPARK/Lean4',
  proofShaLabel: 'SHA-256 απόδειξης',
  gatesHeading: '6 ναυτιλιακές πύλες ασφαλείας',
  gatePass: 'ΕΠΙΤΥΧΕΣ',
  gateBlock: 'ΑΠΟΚΛΕΙΣΜΕΝΟ',
  cryptoHeading: 'Κρυπτογραφία θησαυροφυλακίου',
  cryptoNote: 'Ζωντανός αυτοέλεγχος NIST FIPS 203 ML-KEM-768, X25519 και Ed25519.',
  runSelfTest: 'Εκτέλεση ζωντανού κρυπτο-τεστ',
  runningSelfTest: 'Εκτέλεση…',
  mlKemLabel: 'ML-KEM-768 (FIPS 203)',
  hybridLabel: 'Υβριδικό X25519',
  ed25519Label: 'Υπογραφή Ed25519',
  selfTestPass: 'Ο αυτοέλεγχος κρυπτογραφίας πέτυχε',
  selfTestFail: 'Ο αυτοέλεγχος κρυπτογραφίας απέτυχε',
  sbomHeading: 'Απογραφή λογισμικού (CycloneDX 1.5 SBOM)',
  sbomNote: 'Εξαρτήσεις npm, Cargo, Ada SPARK και Lean 4 με υπογραφή Ed25519.',
  sbomFilterLabel: 'Αναζήτηση στοιχείου ή άδειας',
  sbomFilterPlaceholder: 'π.χ. libcrux, maplibre, MIT',
  allEcosystems: 'Όλα',
  downloadCdx: 'Λήψη .cdx.json',
  downloadSig: 'Λήψη .sig',
  componentsLabel: 'Στοιχεία και εξαρτήσεις',
  copyleftLabel: 'Πλήθος GPL / AGPL',
  signatureLabel: 'Υπογραφή SBOM Ed25519',
  serialLabel: 'Σειριακός αριθμός (RFC 4122)',
  spineHeading: 'Τοπικά άκρα σταθμού',
  spineNote: 'Ζωντανή κατάσταση των 7 άκρων του caelus_daemon.',
  endpointActive: 'συνδεδεμένο',
  endpointIdle: 'μη συνδεδεμένο',
};

const fr: VerificationCopy = {
  titleVerified: 'Preuves de sécurité et inventaire signé vérifiés',
  titleUnverified: 'Preuves formelles locales non vérifiées',
  leadVerified: 'Moteur local connecté ; les portes Ada SPARK 2014 et Lean 4 sont vérifiées en direct.',
  leadUnverified: 'Les empreintes fixes de périphérie ne valent jamais preuve. Sans moteur local natif, le verrou reste affiché « non vérifié ».',
  refresh: 'Actualiser la vérification',
  refreshing: 'Vérification…',
  unverified: 'non vérifié',
  verified: 'vérifié',
  loading: 'Chargement des preuves…',
  formalHeading: 'Preuves formelles de sécurité',
  formalNote: 'État Ada SPARK 2014, Lean 4 et verrou du noyau v7.',
  sparkLabel: 'Ada SPARK 2014 (natif)',
  leanLabel: 'Lean 4 KernelGate',
  v7LockLabel: 'Verrou noyau v7',
  v7LockEdgeNote: 'Empreinte fixe — aucune preuve native SPARK/Lean4',
  proofShaLabel: 'SHA-256 de preuve',
  gatesHeading: '6 portes de sécurité maritime',
  gatePass: 'CONFORME',
  gateBlock: 'BLOQUÉ',
  cryptoHeading: 'Cryptographie du coffre',
  cryptoNote: 'Auto-test en direct NIST FIPS 203 ML-KEM-768, X25519 et Ed25519.',
  runSelfTest: 'Exécuter l’auto-test crypto',
  runningSelfTest: 'Test en cours…',
  mlKemLabel: 'ML-KEM-768 (FIPS 203)',
  hybridLabel: 'X25519 hybride',
  ed25519Label: 'Signature Ed25519',
  selfTestPass: 'Auto-test crypto réussi',
  selfTestFail: 'Auto-test crypto échoué',
  sbomHeading: 'Inventaire logiciel (CycloneDX 1.5 SBOM)',
  sbomNote: 'Dépendances npm, Cargo, Ada SPARK et Lean 4 signées Ed25519.',
  sbomFilterLabel: 'Filtrer un composant ou une licence',
  sbomFilterPlaceholder: 'ex. libcrux, maplibre, MIT',
  allEcosystems: 'Tous',
  downloadCdx: 'Télécharger .cdx.json',
  downloadSig: 'Télécharger .sig',
  componentsLabel: 'Composants et dépendances',
  copyleftLabel: 'Nombre GPL / AGPL',
  signatureLabel: 'Signature SBOM Ed25519',
  serialLabel: 'Numéro de série (RFC 4122)',
  spineHeading: 'Points d’accès de la station',
  spineNote: 'État en direct des 7 points d’accès de caelus_daemon.',
  endpointActive: 'connecté',
  endpointIdle: 'non connecté',
};

export const VERIFICATION_COPY: Record<CaelusLocale, VerificationCopy> = { tr, en, el, fr };
