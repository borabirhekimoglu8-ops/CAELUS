# CAELUS OS — Greek (el-GR) Project Fluent Localization Bundle
# Zero-Missing Parity | WCAG AAA Corporate Maritime Terminology

# --- Core Fail-Closed & Provenance ---
status-no-data = ΧΩΡΙΣ ΔΕΔΟΜΕΝΑ
btn-provenance = ΤΕΚΜΗΡΙΩΣΗ
btn-close = ΚΛΕΙΣΙΜΟ
btn-reset = ΕΠΑΝΑΦΟΡΑ
btn-upload = ΕΠΙΛΟΓΗ ΑΡΧΕΙΟΥ
status-unselected = ΜΗ ΕΠΙΛΕΓΜΕΝΟ
status-loading-module = ΦΟΡΤΩΣΗ ΕΝΟΤΗΤΑΣ...
status-loading-drawer = ΦΟΡΤΩΣΗ ΠΛΑΙΣΙΟΥ...

# --- CARBON Typed Diagnostics (CaelusDiagnostic) ---
diag-fail-closed-data-missing = Αναμονή επαληθευμένων τοπικών δεδομένων (Ασφαλές Κλείδωμα).
diag-z3-berth-loa-exceeded = Υπέρβαση ορίου μήκους προβλήτας ({ $port_unlocode }): IMO { $vessel_imo } ({ $vessel_loa_m } m > { $berth_max_loa_m } m).
diag-colreg-rule19-visibility = Προειδοποίηση ομίχλης COLREG Κανόνας 19: Ορατότητα { $visibility_nm } NM (< { $threshold_nm } NM). Συνιστώμενη ασφαλής ταχύτητα: { $recommended_safe_speed_kn } kn.
diag-z3-ukc-insufficient = Ανεπαρκές περιθώριο βάθους κάτω από την τρόπιδα UKC ({ $corridor }): { $effective_ukc_m } m < { $required_ukc_m } m.
diag-z3-draft-exceeded = Το βύθισμα υπερβαίνει το βάθος προβλήτας ({ $port_unlocode }): { $vessel_draft_m } m > { $max_depth_m } m.
diag-z3-sat-cleared = Οι περιορισμοί ασφάλειας και ελλιμενισμού επαληθεύτηκαν ({ $corridor }).
diag-z3-unknown-rejected = Απορρίφθηκε αβέβαιη κατάσταση ελέγχου — ενεργό ασφαλές κλείδωμα.
diag-z3-ukc-below-minimum = Το ενεργό διάκενο υπό την τρόπιδα ({ $effective_ukc_m } m) στο { $port_unlocode } είναι κάτω από το ελάχιστο όριο ({ $required_min_ukc_m } m).
diag-stcw-double-watch-required = Υπέρβαση ορίου κόπωσης φυλακής STCW ({ $daily_nav_hours } h > { $stcw_limit_hours } h): απαιτούνται τουλάχιστον 2 βάρδιες γέφυρας.
diag-vault-hash-tamper-detected = ΑΝΙΧΝΕΥΘΗΚΕ ΑΛΛΟΙΩΣΗ ΘΗΣΑΥΡΟΦΥΛΑΚΙΟΥ ({ $record_id }): Αναμενόμενο { $expected_sha256 }, πραγματικό { $actual_sha256 }. Ασφαλής διακοπή.
diag-lean4-proof-rejected = ΑΠΟΡΡΙΨΗ ΑΠΟΔΕΙΞΗΣ LEAN 4 ({ $theorem_name }): Η πρόταση ({ $proposal_sha256 }) απέτυχε στην τυπική επαλήθευση πυρήνα. Η μεταβολή αποκλείστηκε.
diag-lean4-kernel-timeout = ΛΗΞΗ ΧΡΟΝΟΥ ΠΥΡΗΝΑ LEAN 4 ({ $theorem_name }): Ο έλεγχος απόδειξης υπερέβη το όριο των { $timeout_ms } ms. Ασφαλές κλείδωμα.
diag-crypto-signature-invalid = ΜΗ ΕΓΚΥΡΗ ΚΡΥΠΤΟΓΡΑΦΙΚΗ ΥΠΟΓΡΑΦΗ ({ $record_id }): Αποτυχία ελέγχου F* Ed25519 στο ύψος Merkle { $merkle_height }.
diag-tla-trace-invariant-breach = ΠΑΡΑΒΙΑΣΗ ΑΝΑΛΛΟΙΩΤΟΥ ΙΧΝΟΥΣ TLA+ ({ $invariant_name }): Το βήμα { $state_step } παραβίασε την τυπική προδιαγραφή πρωτοκόλλου.
diag-spark-berth-ukc-rejected = ΑΠΟΡΡΙΨΗ ΑΣΦΑΛΕΙΑΣ ΠΡΟΒΛΗΤΑΣ ADA SPARK (IMO { $vessel_imo }, { $port_unlocode }): Το ενεργό UKC ({ $effective_ukc_mm } mm) ή οι διαστάσεις παραβιάζουν το όριο ({ $min_ukc_mm } mm).
diag-spark-colreg19-rejected = ΑΠΟΡΡΙΨΗ ADA SPARK ΔΚΑΣ ΚΑΝΟΝΑΣ 19 ({ $visibility_mnm } mNM): Η ταχύτητα ({ $safe_speed_ckn } ckn) υπερβαίνει το όριο περιορισμένης ορατότητας (0.85 × { $rec_speed_ckn } ckn).
diag-spark-imo-checkdigit-invalid = ΑΠΟΡΡΙΨΗ ΨΗΦΙΟΥ ΕΛΕΓΧΟΥ IMO ADA SPARK ({ $imo_candidate }): Η επαλήθευση modulo-10 απέτυχε.
diag-daemon-disconnected = ΑΝΑΜΟΝΗ ΥΠΗΡΕΣΙΑΣ
diag-daemon-connected = 127.0.0.1:8787 • { $transport } • { $count ->
    [one] 1 ΕΓΓΡΑΦΗ
   *[other] { $count } ΕΓΓΡΑΦΕΣ
}
diag-airgap-enforced = ΑΠΟΜΟΝΩΣΗ
diag-airgap-open = ΑΝΟΙΚΤΟ ΔΙΚΤΥΟ

# --- Persistent 48px Command Header & Breadcrumbs ---
header-region-aria = Επάνω Γραμμή Εντολών και Τηλεμετρίας
header-brand-wordmark = CAELUS
header-brand-tagline = ΝΑΥΤΙΛΙΑΚΗ ΔΙΟΙΚΗΣΗ
header-corridor-label = ΔΙΑΔΡΟΜΟΣ
header-distance-label = ΑΠΟΣΤΑΣΗ
header-imo-label = IMO
header-vram-title = Στόχος Μνήμης GPU: < { $target } MiB (Όριο { $budget } MiB) · Εναλλαγή Πίνακα Ελέγχου
header-freshness-live = ΖΩΝΤΑΝΑ · { $age }
header-freshness-stale = ΠΡΟΣΩΡΙΝΗ · { $age }
header-freshness-4d = ΙΧΝΟΣ 4Δ · ΕΚΤΟΣ ΣΥΝΔΕΣΗΣ
header-freshness-live-title = Ζωντανή ροή τηλεμετρίας
header-freshness-stale-title = Προσωρινή ή καθυστερημένη τηλεμετρία ({ $age })
header-freshness-4d-title = Λειτουργία αναπαραγωγής πλου 4Δ εκτός σύνδεσης
header-redaction-active = ΑΠΟΚΡΥΨΗ ΕΝΕΡΓΗ
header-redaction-idle = SHIFT+P
header-redaction-title = Απόκρυψη Εμπορικών Δεδομένων (Shift+P)
header-board-mode = ΣΥΜΒΟΥΛΙΟ
header-board-title = Λειτουργία Παρουσίασης Διοικητικού Συμβουλίου
header-hud-label = HUD
header-hud-title = Ζωντανός Πίνακας Ελέγχου (FPS / Μνήμη / GPU / Δίκτυο)
header-cmd-label = Γρήγορη μετάβαση
header-cmd-title = Γρήγορη μετάβαση (Ctrl+K)
header-daemon-aria = Σφραγίδα προέλευσης τοπικής υπηρεσίας θησαυροφυλακίου
header-lang-title = Γλώσσα Διεπαφής και Αναφορών (TR / EN / EL / FR)
breadcrumb-aria = Ιεραρχία Λιμένα και Πλοίου
breadcrumb-port-authority = Λιμενική Αρχή
breadcrumb-coastal-facility = Παράκτια Εγκατάσταση
breadcrumb-berth = Προβλήτα
breadcrumb-vessel = Πλοίο
breadcrumb-unassigned-authority = Δεν επιλέχθηκε λιμάνι
breadcrumb-unassigned-facility = Αναμονή Τερματικού
breadcrumb-unassigned-berth = Αναμονή Προβλήτας
breadcrumb-unassigned-vessel = Δεν επιλέχθηκε πλοίο

# --- Left Collapsible Navigation Rail (56px <-> 240px) ---
rail-aria = Κύρια Πλοήγηση Χώρου Εργασίας
rail-expand = Ανάπτυξη Πλευρικής Γραμμής
rail-collapse = Σύμπτυξη Πλευρικής Γραμμής
rail-more = Περισσότερα
rail-section-plan = Σχεδιασμός
rail-section-watch = Παρακολούθηση
rail-section-ports = Λιμάνια
rail-section-reports = Αναφορές
rail-section-lab = Εργαστήριο
rail-domain-globe = Υδρόγειος 3Δ/4Δ & Γέφυρα
rail-domain-fleet = Στόλος & Επισκόπηση 360°
rail-domain-ports-authorities = Λιμένες & Αρχές
rail-domain-manifests-commercial = Δηλωτικά & Εμπορικά
rail-domain-executive-finance = Διοίκηση & Οικονομικά
rail-domain-local-vault = Τοπικό Αρχείο & Πυρήνας CAELUS

# --- Role Profiles (M47) ---
role-group-aria = Επιχειρησιακό Προφίλ Ρόλου
role-executive = Διοίκηση
role-bridge = Επιχειρήσεις / Πλοίαρχος
role-compliance = Συμμόρφωση / Νηογνώμονας

# --- Slot Headings & Contextual Inspector Drawer ---
slot-show-all-roles = Εμφάνιση Όλων των Ρόλων ({ $visible }/{ $total })
slot-role-filtered = Φίλτρο Ρόλου: { $role } ({ $visible }/{ $total })
slot-chrome-title = Καθολική Γραμμή Εντολών και Χώρος Εργασίας
slot-bridge-inspector-title = Επιθεωρητής Γέφυρας
slot-bridge-inspector-toggle = Επιθεωρητής Γέφυρας
slot-bridge-inspector-resize-aria = Αλλαγή πλάτους δεξιού πλαισίου επιθεώρησης
slot-ports-title = Ενότητες Λιμένων, Πρακτόρων και Αρχών
slot-ports-subtitle = Τελωνείο, λιμενικά τέλη, αξιολόγηση πρακτόρων και συμβάσεις για το ενεργό ζεύγος UN/LOCODE
slot-manifests-title = Δηλωτικά, Επιβάτες και Εμπορικές Λειτουργίες
slot-manifests-subtitle = Άνεση επιβατών, πληρότητα, επιβίβαση και απόδοση ναύλων ενεργού πλου
slot-executive-title = Διοίκηση, Οικονομικά και Βιωσιμότητα Στόλου
slot-executive-subtitle = Εξυπηρέτηση δανείου, ρευστότητα 90 ημερών, αποκλίσεις CSV, γράφημα ευαισθησίας και σύγκριση A/B
slot-vault-title = Εταιρική Μνήμη, Τοπικό Αρχείο & Πυρήνας CAELUS

# --- Provenance Popover ---
prov-dialog-aria = Επαλήθευση Πηγής και Γενεαλογία Δεδομένων
prov-seal-heading = ΣΦΡΑΓΙΔΑ ΠΡΟΕΛΕΥΣΗΣ • { $tier }
prov-status-label = ΚΑΤΑΣΤΑΣΗ
prov-status-fresh = ΕΓΚΥΡΟ (ΕΠΑΛΗΘΕΥΜΕΝΟ)
prov-status-stale = ΛΗΓΜΕΝΟ (ΥΠΕΡΒΑΣΗ TTL)
prov-uri-label = URI
prov-utc-label = UTC
prov-sha-label = SHA-256
prov-lineage-heading = ΓΕΝΕΑΛΟΓΙΑ ΥΠΟΛΟΓΙΣΜΟΥ

# --- Command Palette OS (Ctrl+K Fuzzy Search) ---
cmd-dialog-aria = Παλέτα Εντολών CAELUS
cmd-search-aria = Αναζήτηση λιμένων, πλοίων, ενοτήτων ή εντολών
cmd-search-placeholder = Αναζήτηση λιμένα, πλοίου (IMO) ή οθόνης (Ctrl+K)
cmd-airgap-btn = ΑΠΟΜΟΝΩΣΗ: { $state }
cmd-airgap-locked = ΚΛΕΙΔΩΜΕΝΟ
cmd-airgap-open = ΑΝΟΙΚΤΟ
cmd-privacy-btn = ΠΕΠΛΟ ΑΠΟΡΡΗΤΟΥ (SHIFT+P)
cmd-close-btn = ΚΛΕΙΣΙΜΟ (ESC)
cmd-section-modules = ΕΠΙΧΕΙΡΗΣΙΑΚΕΣ ΕΝΟΤΗΤΕΣ (M01–M50)
cmd-section-ports = ΛΙΜΕΝΕΣ (UN/LOCODE)
cmd-section-vessels = ΝΗΟΛΟΓΗΜΕΝΑ ΠΛΟΙΑ (IMO)
cmd-section-actions = ΓΡΗΓΟΡΕΣ ΕΝΕΡΓΕΙΕΣ
cmd-section-vault = ΕΓΓΡΑΦΕΣ ΤΟΠΙΚΟΥ ΑΡΧΕΙΟΥ
cmd-daemon-unreachable = Η τοπική υπηρεσία CAELUS (127.0.0.1:8787) δεν είναι προσβάσιμη — ενεργό τοπικό ευρετήριο.
cmd-no-results = Δεν βρέθηκαν αντίστοιχοι λιμένες, πλοία IMO, ενότητες ή εγγραφές.
cmd-action-lock-toggle = Εναλλαγή Κλειδώματος Σχεδίου (M48)
cmd-action-copy-5line = Αντιγραφή Σύνοψης 5 Γραμμών (M46)
cmd-action-print-a4 = Εκτύπωση Σύνοψης Διοίκησης A4 (M25)
cmd-action-print-auth = Εκτύπωση Τεχνικού Φακέλου Αρχών (M31)
cmd-action-cycle-lang = Αλλαγή Γλώσσας (TR / EN / EL / FR)

# --- Local Offline File Dropzones (M38 & M45) ---
dropzone-m38-prompt = Σύρετε ή επιλέξτε τοπικό αρχείο JSON ή μεταδεδομένα PDF σύμβασης πράκτορα
dropzone-m38-loaded = Φορτώθηκε: { $filename } • Λήξη: { $expiry } • SLA: { $sla } ημ.
dropzone-m38-invalid = Μη έγκυρο αρχείο σύμβασης — απαιτείται JSON/PDF μεταδεδομένων με `expiryDateIso` (YYYY-MM-DD).
dropzone-m45-prompt = Σύρετε ή επιλέξτε τοπικό αρχείο CSV πραγματικών πλόων
dropzone-m45-loaded = Φορτώθηκε: { $filename } • { $rows } γραμμές πλου • Μέση απόκλιση: { $variance }%
dropzone-m45-invalid = Μη έγκυρο αρχείο CSV — απαιτείται τουλάχιστον 1 αριθμητική γραμμή απόκλισης.
dropzone-clear = ΚΑΘΑΡΙΣΜΟΣ

# --- Charts (SensitivityTornadoChart & AbSplitComparePanel) ---
chart-tornado-title = Διάγραμμα Ευαισθησίας Tornado (±15% Διαταραχή)
chart-tornado-empty-title = ΔΙΑΓΡΑΜΜΑ ΕΥΑΙΣΘΗΣΙΑΣ TORNADO
chart-tornado-empty-hint = Επιλέξτε λιμένα αναχώρησης/προορισμού και πλοίο για ανάλυση ευαισθησίας.
chart-tornado-most-fragile = Πιο ευαίσθητος παράγοντας
chart-tornado-base-margin = ΒΑΣΙΚΟ ΠΕΡΙΘΩΡΙΟ
chart-tornado-driver-load = Συντελεστής Πληρότητας (±15%)
chart-tornado-driver-fare = Μέσος Ναύλος Εισιτηρίου (±15%)
chart-tornado-driver-fuel = Τιμή Μονάδας Καυσίμου (±15%)
chart-tornado-driver-dues = Λιμενικά Τέλη (±15%)
chart-tornado-driver-ets = Κόστος Άνθρακα EU ETS (±15%)
chart-ab-title = Σύγκριση A/B (Άμεση Διαφορά Δ Δύο Πλοίων)
chart-ab-select-aria = Πλοίο Σύγκρισης B
chart-ab-select-placeholder = Επιλέξτε Πλοίο B (IMO)...
chart-ab-col-metric = ΔΕΙΚΤΗΣ
chart-ab-col-delta = Δ (B − A)
chart-ab-row-draft = Βύθισμα Πλοίου
chart-ab-row-pax = Χωρητικότητα Επιβατών
chart-ab-row-duration = Διάρκεια Μονής Διαδρομής
chart-ab-row-fuel = Κόστος Καυσίμου Διαδρομής

# --- Units ---
unit-score-100 = /100
unit-eur-nm = €/NM
unit-min = λεπτά
unit-eur = €
unit-pct = %
unit-eur-day = €/ημέρα
unit-days-yr = ημ./έτος
unit-hours-day = ώρ./ημέρα
unit-nm = NM
unit-days = ημέρες
unit-records = εγγραφές
unit-vhf = VHF Καν.
unit-kn = kn
unit-eur-yr = €/έτος
unit-m-ukc = m UKC
unit-fal = Έντυπα FAL
unit-pax-leg = PAX/πλου
unit-a4-page = Σελίδα A4
unit-eur-yr-risk = €/έτος ρίσκο
unit-pts-threshold = μονάδες όριο
unit-eur-yr-net = €/έτος καθ.
unit-m-loa = m LOA
unit-vault-rec = εγγραφές αρχείου
unit-jurisdictions = δικαιοδοσίες
unit-data-nodes = κόμβοι δεδομένων
unit-pax-day = PAX/ημέρα
unit-langs = ενεργές γλώσσες
unit-m-depth = m βάθος
unit-scenarios = σενάρια
unit-notes = σημειώσεις
unit-live-src = ζωντανή πηγή
unit-pct-local = % τοπικό
unit-pct-var = % απόκλιση
unit-lines = γραμμές
unit-role-profiles = προφίλ ρόλων
unit-steps = βήματα
unit-line = γραμμή
unit-locked = ΚΛΕΙΔΩΜΕΝΟ
unit-open = ΑΝΟΙΚΤΟ

# --- 50 Vision Modules (M01–M50) ---
mod-m01-title = Δείκτης Άνεσης Επιβατών Εν Πλω
mod-m01-sub = Δείκτης άνεσης βάσει ύψους κύματος (Hs) και μήκους LOA
mod-m01-detail = Κύμα { $wave } m • LOA { $loa } m
mod-m01-wait = Αναμονή διαδρομής και πλοίου IMO

mod-m02-title = Βαθμός Άνεσης Οικογενειών & Ηλικιωμένων
mod-m02-sub = Ευαισθησία κίνησης και πρόσβασης (ποινή κύματος -12 μον.)
mod-m02-detail-calm = Ήρεμο προφίλ πλου
mod-m02-detail-assist = Συνιστάται πρόσθετη υποστήριξη σαλονιού
mod-m02-wait = Δεν επιλέχθηκε πλοίο

mod-m03-title = Αξία Ναύλου ανά Ναυτικό Μίλι
mod-m03-sub = Μέσος ναύλος επιβάτη ανά ναυτικό μίλι (EUR/NM)
mod-m03-detail = { $origin } → { $dest } ({ $dist } NM)
mod-m03-wait = Δεν επιλέχθηκε διάδρομος UN/LOCODE

mod-m04-title = Διάρκεια Πλου & Προφίλ Ηλιοφάνειας
mod-m04-sub = Χρόνος μονής διαδρομής και δυναμικό γεωγραφικό πλάτος
mod-m04-detail = Πλάτος { $lat1 }° → { $lat2 }°
mod-m04-wait = Χωρίς συντεταγμένες διαδρόμου

mod-m05-title = Ροή Πεζών Τερματικού & Χρόνος Ελλιμενισμού
mod-m05-sub = Ροή επιβατών από πύλη σε προβλήτα εντός παραθύρου παραμονής
mod-m05-detail = Κύκλος τερματικού { $origin } & { $dest }
mod-m05-wait = Αναμονή δεδομένων λιμένα

mod-m06-title = Προσφορά Ομάδας 30 Επιβατών
mod-m06-sub = Τιμολόγηση ομίλου 30 επιβατών με έκπτωση όγκου 12%
mod-m06-detail = Προσφορά μονής διαδρομής 30 PAX
mod-m06-wait = Αναμονή διαδρομής και πλοίου

mod-m07-title = Χάρτης Πληρότητας Θέσεων vs Νεκρού Σημείου
mod-m07-sub = Στόχος πληρότητας έναντι επιχειρησιακού νεκρού σημείου
mod-m07-detail = Νεκρό σημείο: { $bep }%
mod-m07-wait = Η διαδρομή δεν έχει υπολογιστεί

mod-m08-title = Ευαισθησία Ακυρώσεων & Επιστροφών 6%
mod-m08-sub = Αποθεματικό επιστροφών 6% λόγω καιρού ή προγράμματος
mod-m08-detail = Περιθώριο επιστροφής επί ημερήσιων ακαθάριστων εσόδων
mod-m08-wait = Χωρίς δεδομένα εσόδων

mod-m09-title = Εκτίμηση Χρόνου Φόρτωσης Αποσκευών & Οχημάτων
mod-m09-sub = Διάρκεια επιβίβασης/αποβίβασης βάσει ροής PAX και ράμπας Ro-Ro
mod-m09-detail-roro = Χωρητικότητα Ro-Ro: { $cars } οχήματα
mod-m09-detail-pax = Μόνο επιβάτες (χωρίς ράμπα Ro-Ro)
mod-m09-wait = Δεν επιλέχθηκε πλοίο

mod-m10-title = Αντίστροφη Μέτρηση Εποχικής Περιόδου
mod-m10-sub = Εποχική ένταση βάσει 215 ετήσιων ημερών λειτουργίας
mod-m10-detail = Ετήσιο πρόγραμμα { $origin }-{ $dest }
mod-m10-wait = Αναμονή ενεργού διαδρόμου

mod-m11-title = Κόπωση Πληρώματος STCW & Διπλή Φυλακή
mod-m11-sub = Ημερήσιος φόρτος γέφυρας έναντι ορίων STCW (>11 ώρ. διπλή φυλακή)
mod-m11-detail-ok = Συμβατό με ελάχιστη ανάπαυση 10 ωρών STCW
mod-m11-detail-warn = Απαιτείται διπλό πλήρωμα φυλακής
mod-m11-wait = Δεν επιλέχθηκε πρόγραμμα πλου

mod-m12-title = Δείκτης Κινδύνου Πρόσδεσης Ανέμου & Κύματος
mod-m12-sub = Συνδυασμένος δείκτης δυσκολίας πρόσδεσης από πλευρικό άνεμο και κύμα
mod-m12-detail = Άνεμος { $wind } kn • Κύμα { $wave } m
mod-m12-wait = Δεν επιλέχθηκε λιμένας

mod-weather-unknown = Δεν υπάρχουν δεδομένα καιρού
mod-m13-title = Ορατότητα & Ζώνη Ομίχλης COLREG Κανόνας 19
mod-m13-sub = Παρακολούθηση περιορισμένης ορατότητας (<2.0 NM)
mod-m13-detail-clear = Καθαρή ορατότητα — κανονική φυλακή ραντάρ
mod-m13-detail-fog = Περιορισμένη ορατότητα — ραντάρ + ηχητικά σήματα
mod-m13-wait = Αναμονή διαδρομής

mod-m14-title = Χρονόμετρο Ανεφοδιασμού Καυσίμων
mod-m14-sub = Εκτιμώμενο διάστημα ανεφοδιασμού βάσει ημερήσιας κατανάλωσης
mod-m14-detail = Κατανάλωση ανά κυκλικό πλου: { $fuelKg } kg
mod-m14-wait = Χωρίς προφίλ καυσίμων

mod-m15-title = Σημειωματάριο Μνήμης Λιμένων Πλοιάρχου
mod-m15-sub = Επαληθευμένες σημειώσεις προβλήτας από το τοπικό αρχείο
mod-m15-detail-ok = Φάκελος εισερχομένων: { $inbox }
mod-m15-wait = ΑΝΑΜΟΝΗ ΥΠΗΡΕΣΙΑΣ (127.0.0.1:8787)

mod-m16-title = Δυναμική Κάρτα Έκτακτης Ανάγκης MRCC & VHF 16
mod-m16-sub = Ετοιμότητα MRCC ζεύγους χωρών και φυλακή καναλιού VHF 16
mod-m16-detail = Ζεύγος χωρών: { $c1 } ↔ { $c2 } MRCC
mod-m16-wait = Αναμονή δυναμικού ζεύγους UN/LOCODE

mod-m17-title = Ασφαλής Ταχύτητα Κακοκαιρίας (0.85x)
mod-m17-sub = Μειωμένη ταχύτητα ασφαλείας για περιορισμό κυματικής καταπόνησης
mod-m17-detail = Ονομαστική { $nominal } kn → Ασφαλής ταχύτητα (-15%)
mod-m17-wait = Χωρίς προφίλ ταχύτητας

mod-m18-title = Επιθεωρήσεις Κλάσης & Ετήσιος Δεξαμενισμός
mod-m18-sub = Ετήσιο αποθεματικό νηογνώμονα και δεξαμενισμού
mod-m18-detail = IMO { $imo } • Κλάση: { $society }
mod-m18-wait = Δεν επιλέχθηκε πλοίο IMO

mod-m19-title = Νυκτερινή Ναυσιπλοΐα & Περιθώριο UKC
mod-m19-sub = Ενεργό περιθώριο βάθους κάτω από την τρόπιδα έναντι ελαχίστου
mod-m19-detail = Απαιτούμενο ελάχιστο UKC: { $minUkc } m
mod-m19-wait = Αναμονή προφίλ βαθυμετρίας

mod-m20-title = Φάκελος Ετοιμότητας Εντύπων IMO FAL 1–7
mod-m20-sub = Λίστα ελέγχου εγγράφων κατάπλου/απόπλου IMO FAL 1–7
mod-m20-detail = { $origin } → { $dest } (IMO { $imo })
mod-m20-wait = Αναμονή διαδρομής και πλοίου IMO

mod-m21-title = Σχέδιο Τραπεζικού Δανείου & Καθαρού Πλεονάσματος
mod-m21-sub = Ετήσια ικανότητα εξυπηρέτησης χρέους μετά από συντήρηση
mod-m21-detail = 215 ημέρες λειτουργίας − ετήσια συντήρηση κλάσης
mod-m21-wait = Αναμονή διαδρομής και πλοίου

mod-m22-title = Προσομοιωτής Κατανομής Εταιρικής Συμμετοχής
mod-m22-sub = Ετήσια καθαρή διανομή για μερίδιο { $share }%
mod-m22-detail = Επιλεγμένο ποσοστό: { $share }%
mod-m22-action-60 = ΟΡΙΣΜΟΣ 60%
mod-m22-action-50 = ΟΡΙΣΜΟΣ 50%

mod-m23-title = Κεφάλαιο Κίνησης Πρώτων 90 Ημερών
mod-m23-sub = Ταμειακό απόθεμα 90 ημερών για καύσιμα, λιμενικά τέλη, ETS και συντήρηση
mod-m23-detail = Απόθεμα ρευστότητας 90 ημερών
mod-m23-wait = Ελλιπή οικονομικά στοιχεία

mod-m24-title = Νεκρό Σημείο Ναύλωσης vs Αγοράς
mod-m24-sub = Απαιτούμενοι επιβάτες νεκρού σημείου ανά σκέλος
mod-m24-detail = Πληρότητα νεκρού σημείου: { $bep }%
mod-m24-wait = Αναμονή διαδρομής

mod-m25-title = Σύνοψη Επενδυτή Μίας Σελίδας (Λευκό A4)
mod-m25-sub = Καθαρή εκτύπωση A4 με κρυπτογραφική σφραγίδα SHA-256
mod-m25-detail = Άμεση εκτύπωση σε εταιρική μορφή A4
mod-m25-action = ΕΚΤΥΠΩΣΗ A4
mod-m25-toast = Η σύνοψη επενδυτή White A4 εστάλη για εκτύπωση.

mod-m26-title = Ασπίδα EBITDA σε Σοκ Καυσίμων/Συναλλάγματος 15%
mod-m26-sub = Ετήσια επίδραση EBITDA από αύξηση κόστους καυσίμου/FX 15%
mod-m26-detail = Βασική τιμή καυσίμου: { $fuelPrice } €/τόνο

mod-m27-title = Λίστα Κόστους Έναρξης Νέας Γραμμής
mod-m27-sub = Εγγύηση λιμενικών τελών 30 ημερών + 18% προετοιμασία κλάσης
mod-m27-detail = Κόστη έναρξης { $origin } → { $dest }
mod-m27-wait = Δεν επιλέχθηκε διάδρομος

mod-m28-title = Οδικός Χάρτης Επέκτασης Στόλου
mod-m28-sub = Ενεργοποίηση δεύτερου πλοίου (απόσταση από πληρότητα 82%)
mod-m28-detail-triggered = Το όριο χωρητικότητας δεύτερου πλοίου ΞΕΠΕΡΑΣΤΗΚΕ
mod-m28-detail-band = Εντός ορίου χωρητικότητας ενός πλοίου
mod-m28-wait = Χωρίς δεδομένα πληρότητας

mod-m29-title = Δείκτης Ασφάλισης H&M + P&I
mod-m29-sub = Ετήσια εκτίμηση ασφάλισης σκάφους και ευθύνης βάσει LOA
mod-m29-detail = IMO { $imo } • LOA { $loa } m
mod-m29-wait = Δεν επιλέχθηκε πλοίο IMO

mod-m30-title = Παρακολούθηση Ετήσιου Στόχου Καθαρών Εσόδων
mod-m30-sub = Ετήσια πρόβλεψη καθαρών εσόδων 6 καναλιών
mod-m30-detail = Μέση προμήθεια καναλιών: { $comm }%
mod-m30-wait = Αναμονή εμπορικού μοντέλου

mod-m31-title = Τεχνικός Φάκελος Αρχών (Με Απόκρυψη)
mod-m31-sub = Καθαρός τεχνικός φάκελος λιμένα χωρίς EBITDA, κέρδη και προμήθειες
mod-m31-detail = Μόνο τεχνικά στοιχεία υπό Shift+P (Βύθισμα { $draft } m)
mod-m31-wait = Αναμονή διαδρόμου και πλοίου
mod-m31-action = ΤΕΧΝΙΚΗ ΕΚΤΥΠΩΣΗ
mod-m31-toast = Ο τεχνικός φάκελος αρχών χωρίς εμπορικά δεδομένα είναι έτοιμος για εκτύπωση.

mod-m32-title = Κάρτα Απόδοσης Ναυτιλιακού Πράκτορα
mod-m32-sub = Επαληθευμένα μητρώα πρακτόρων από το τοπικό αρχείο
mod-m32-detail = Ερώτημα αρχείου { $origin } / { $dest }
mod-m32-wait = Αναμονή κωδικού λιμένα

mod-m33-title = Πρόβλεψη Ουράς Τελωνείου & Διαβατηρίων
mod-m33-sub = Εκτίμηση χρόνου αναμονής βάσει συνόρων και επιβατικού φόρτου
mod-m33-detail-intl = Διεθνής διέλευση ({ $c1 } → { $c2 })
mod-m33-detail-dom = Εθνική ακτοπλοϊκή γραμμή ({ $c1 })
mod-m33-wait = Δεν επιλέχθηκε διάδρομος

mod-m34-title = Διμερές Ημερολόγιο Ωρών & Αργιών
mod-m34-sub = Δυναμική αντιστοίχιση χωρών ISO-3166 αναχώρησης/προορισμού
mod-m34-detail = { $c1 } ({ $origin }) ↔ { $c2 } ({ $dest })
mod-m34-wait = Αναμονή ζεύγους χωρών

mod-m35-title = Πίνακας Σύγκρισης Ημερήσιων Λιμενικών Τελών
mod-m35-sub = Συνολικά ημερήσια τέλη ελλιμενισμού, φαρικών και πλοήγησης
mod-m35-detail = Συνολικά τέλη { $origin } + { $dest }
mod-m35-wait = Η διαδρομή δεν έχει υπολογιστεί

mod-m36-title = Δείκτες Περιφερειακών Εκδηλώσεων & Φεστιβάλ
mod-m36-sub = Αντιστοίχιση αιχμών ζήτησης με τοπικά ημερολόγια CSV/ICS
mod-m36-detail = Προσθέστε τοπικά ημερολόγια CSV/ICS στον φάκελο εισερχομένων

mod-m37-title = Ενημέρωση Δήμου & Τοπικών Αρχών PAX
mod-m37-sub = Εκτιμώμενη ημερήσια κίνηση επιβατών και τοπικός οικονομικός αντίκτυπος
mod-m37-detail = { $originName } ↔ { $destName }
mod-m37-wait = Αναμονή διαδρομής

mod-m38-title = Παρακολούθηση Λήξης Σύμβασης Πράκτορα
mod-m38-sub = Ειδοποίηση ανανέωσης και SLA (Ασφαλές Κλείδωμα τοπικού αρχείου)
mod-m38-wait = Φορτώστε τοπικό JSON/PDF μεταδεδομένων σύμβασης (ΧΩΡΙΣ ΔΕΔΟΜΕΝΑ)

mod-m39-title = Τετράγλωσση Εξαγωγή Ναυλολογίου Επιβατών
mod-m39-sub = Συγχρονισμένο τιμολόγιο και δρομολόγιο σε TR / EN / EL / FR
mod-m39-detail = Ενεργός ναύλος: { $fare } € • 4 γλωσσικά πρότυπα έτοιμα
mod-m39-wait = Ενεργό τετράγλωσσο πακέτο TR / EN / EL / FR

mod-m40-title = Σημειώσεις Ανεφοδιασμού & Ελαχίστου Βάθους Λιμένα
mod-m40-sub = Ελάχιστο διαθέσιμο βάθος σε λιμένες αναχώρησης και προορισμού
mod-m40-detail = { $origin } ({ $d1 } m) / { $dest } ({ $d2 } m)
mod-m40-wait = Αναμονή δεδομένων βάθους

mod-m41-title = Φάκελος Σεναρίου & Επιλογέας Ενεργού Σχεδίου
mod-m41-sub = Ετικέτα ενεργού σεναρίου και τοπική έκδοση
mod-m41-label = ΣΕΝΑΡΙΟ
mod-m41-detail = Ενεργός φάκελος: { $name }

mod-m42-title = Σημειώσεις Αποφάσεων Ομάδας
mod-m42-sub = Χρονοσφραγισμένη τεκμηρίωση αλλαγών παραμέτρων στη μνήμη συνεδρίας
mod-m42-btn = ΣΗΜΕΙΩΣΕΙΣ ({ $count })
mod-m42-placeholder = Προσθήκη αιτιολόγησης απόφασης...
mod-m42-aria = Πεδίο αιτιολόγησης απόφασης
mod-m42-seal-btn = ΣΦΡΑΓΙΣΗ ΣΗΜΕΙΩΣΗΣ
mod-m42-toast = Η σημείωση απόφασης σφραγίστηκε στο ημερολόγιο σεναρίου.
mod-m42-empty = Δεν έχουν καταχωριστεί σημειώσεις απόφασης ακόμη.

mod-m43-title = Πρωινή Επιχειρησιακή Σύνοψη 60 Δευτερολέπτων
mod-m43-sub = Ενεργός διάδρομος, άνεμος και κατάσταση τοπικής υπηρεσίας
mod-m43-btn = ΣΥΝΟΨΗ 60Δ
mod-m43-detail = { $origin }→{ $dest } • Άνεμος { $wind } kn
mod-m43-wait = Η σύνοψη ενεργοποιείται με την επιλογή διαδρόμου

mod-m44-title = Τοπικό Φωνητικό Ημερολόγιο Καταστρώματος
mod-m44-sub = 100% τοπικό φωνητικό ημερολόγιο εκτός σύνδεσης (0 εξωτερικές κλήσεις)
mod-m44-btn = ΦΩΝΗΤΙΚΗ ΣΗΜΕΙΩΣΗ
mod-m44-detail = Πλήρης απομόνωση — μηδενικές εξωτερικές κλήσεις φωνής
mod-m44-toast = Άνοιξε το τοπικό φωνητικό ημερολόγιο καταστρώματος.

mod-m45-title = Απόκλιση Προγραμματισμένου vs Πραγματικού Πλου (CSV)
mod-m45-sub = Ντετερμινιστικός υπολογισμός απόκλισης από τοπικό CSV (Ασφαλές Κλείδωμα)
mod-m45-wait = Φορτώστε τοπικό αρχείο CSV πραγματικών πλόων (ΧΩΡΙΣ ΔΕΔΟΜΕΝΑ)

mod-m46-title = Αντιγραφή Σύνοψης 5 Γραμμών με 1 Κλικ
mod-m46-sub = Αντιγράφει διάδρομο, IMO, UKC, ημερήσιο περιθώριο και κλείδωμα
mod-m46-btn = 5 ΓΡΑΜΜΕΣ
mod-m46-toast = Η σύνοψη 5 γραμμών αντιγράφηκε στο πρόχειρο.

mod-m47-title = Επιλογέας Προφίλ Επιχειρησιακού Ρόλου
mod-m47-sub = Φίλτρο προβολής Διοίκησης / Γέφυρας / Συμμόρφωσης

mod-m48-title = Κλείδωμα Σχεδίου (Προστασία Αλλαγών)
mod-m48-sub = Κλείδωμα εγκεκριμένων παραμέτρων έναντι τυχαίας επεξεργασίας
mod-m48-btn-locked = ΚΛΕΙΔΩΜΕΝΟ
mod-m48-btn-open = ΚΛΕΙΔΩΜΑ
mod-m48-toast-locked = Το σχέδιο κλειδώθηκε — αποκλείστηκαν τυχαίες αλλαγές.
mod-m48-toast-open = Το σχέδιο ξεκλειδώθηκε — ενεργή επεξεργασία παραμέτρων.

mod-m49-title = Γρήγορος Οδηγός Έναρξης 4 Βημάτων
mod-m49-sub = Επιλογή UN/LOCODE → Πλοίο IMO → Έλεγχος 3Δ/UKC → Εκτύπωση A4
mod-m49-btn = ΟΔΗΓΟΣ
mod-m49-step1 = 1. Επιλέξτε ζεύγος λιμένων αναχώρησης και προορισμού UN/LOCODE.
mod-m49-step2 = 2. Ορίστε επαληθευμένο πλοίο IMO από τον επιλογέα.
mod-m49-step3 = 3. Επαληθεύστε UKC και COLREG στην Υδρόγειο 3Δ/4Δ και τον Επιθεωρητή Γέφυρας.
mod-m49-step4 = 4. Εξάγετε τη Σύνοψη Διοίκησης White A4 ή τον Τεχνικό Φάκελο Αρχών.

mod-m50-title = Ήρεμη Γραμμή Επιβεβαίωσης Κατάστασης
mod-m50-sub = Μονόγραμμη μονόχρωμη επιβεβαίωση χωρίς οπτικό θόρυβο
mod-m50-default = Σύστημα έτοιμο — οι τοπικές εγγραφές είναι συνεπείς.
mod-m50-test-toast = Η ενέργεια επαληθεύτηκε — όλες οι τοπικές εγγραφές είναι συνεπείς.

# --- 4D WGS84 Globe & Timeline Scrubber ---
globe-scrubber-aria = Χρονογραμμή Πλου 4Δ
globe-scrubber-play = Αναπαραγωγή Πλου 4Δ
globe-scrubber-pause = Παύση Πλου 4Δ
globe-hlod-lod0 = LOD0 (<1,5 km · Πλήρες Μοντέλο 3Δ)
globe-hlod-lod1 = LOD1 (1,5–15 km · Σκαρί Στιγμιότυπου)
globe-hlod-lod2 = LOD2 (>15 km · Διάνυσμα Κατεύθυνσης)
globe-precision-badge = WGS84 RTE+ds64 (<1 mm)

# --- Fleet Studio, 3D GLB / NVIDIA OpenUSD Room, Ada SPARK & RAPIDS Lakehouse ---
fleet-studio-title = Στούντιο Στόλου και 3D Πλοίων
fleet-empty-state = Το θησαυροφυλάκιο στόλου είναι κενό. Δημιουργήστε εταιρικό προφίλ και προσθέστε το πρώτο σας πλοίο.
fleet-photo-dropzone = Σύρετε εδώ φωτογραφία προφίλ πλοίου (παραγωγή .GLB σε CPU < 1 δευτ.)
fleet-btn-flip-bow = Αντιστροφή Πλώρης (+Z)
fleet-btn-parametric-fallback = Χρήση Παραμετρικής Γάστρας
fleet-btn-seal-vault = Προσθήκη στον Στόλο & Σφράγιση

studio-tier-cpu = Μηχανή: CPU-Native INT8 (< 1 δευτ.)
studio-tier-tensorrt = Μηχανή: NVIDIA TensorRT (< 50 ms)
studio-btn-export-usd = Εξαγωγή OpenUSD (.usdc)
studio-badge-ada-spark-ok = Πύλη Ασφαλείας Ada SPARK: ΕΠΑΛΗΘΕΥΜΕΝΗ
studio-badge-rapids-synced = Σύνοψη Parquet Spark + RAPIDS: ΕΤΟΙΜΗ

studio-badge-ada-spark-halt = Πύλη Ασφαλείας Ada SPARK: ΑΣΦΑΛΗΣ ΔΙΑΚΟΠΗ
studio-badge-rapids-pending = Σύνοψη Parquet Spark + RAPIDS: ΣΕ ΑΝΑΜΟΝΗ
studio-badge-rapids-sync-btn = Συγχρονισμός Parquet
studio-badge-rapids-detail = M07 · M33 · M45 — { $rows } γραμμές · { $sizeKb } KB
studio-btn-export-glb = Εξαγωγή .GLB
studio-btn-open-globe = Άνοιγμα στην Υδρόγειο 3D
studio-btn-custom-cad = Μεταφόρτωση Προσαρμοσμένου CAD (.glb)
studio-tab-photo-forge = Φωτογραφία σε .GLB
studio-tab-custom-cad = Προσαρμοσμένο CAD (.glb)
studio-cad-dropzone = Σύρετε εδώ αρχείο CAD .glb ή επιλέξτε αρχείο
studio-forging-progress = Δημιουργία 3D γάστρας και χρωματισμού ({ $tier })...
studio-forge-ready = Μοντέλο 3D επαληθεύτηκε ({ $tris } τρίγωνα · { $kb } KB · { $ms } ms)
studio-forge-error = Αποτυχία επαλήθευσης παραγωγής μοντέλου 3D.
studio-room-empty-hint = Δημιουργήστε εταιρικό προφίλ και σύρετε φωτογραφία πλοίου ή χρησιμοποιήστε Παραμετρική Γάστρα.
studio-cam-iso = Ισομετρική
studio-cam-port = Αριστερά
studio-cam-starboard = Δεξιά
studio-cam-bow = Πλώρη
studio-waterline-label = Ίσαλος Z = 0,00 m · Επίπεδο Ασφαλείας UKC ({ $ukc } m)
studio-dim-loa = LOA { $val } m
studio-dim-beam = ΠΛΑΤΟΣ { $val } m
studio-dim-draft = ΒΥΘΙΣΜΑ { $val } m
studio-bow-flipped = Πλώρη +Z Ανεστραμμένη (180°)
studio-bow-standard = Πλώρη +Z Κανονική
studio-formal-gate-label = Ada SPARK (GNATprove) + Z3/Lean 4
studio-formal-cleared = ΕΓΚΡΙΘΗΚΕ
studio-formal-halt = ΑΣΦΑΛΗΣ ΔΙΑΚΟΠΗ
studio-ed25519-verified = Υπογραφή Ed25519: ΕΠΑΛΗΘΕΥΜΕΝΗ
studio-ed25519-pending = Υπογραφή Ed25519: ΑΝΑΜΟΝΗ ΣΦΡΑΓΙΣΗΣ
prov-ed25519-label = ΥΠΟΓΡΑΦΗ ED25519
prov-formal-gate-label = ΤΥΠΙΚΗ ΠΥΛΗ

fleet-company-heading = ΕΤΑΙΡΙΚΟ ΠΡΟΦΙΛ
fleet-company-select-aria = Επιλογή εταιρικού προφίλ
fleet-company-none = Δεν επιλέχθηκε εταιρικό προφίλ
fleet-company-new-btn = + Νέα Εταιρεία
fleet-company-save-btn = Αποθήκευση Εταιρείας
fleet-company-legal-name = Επίσημη Επωνυμία
fleet-company-short-code = Σύντομος Κωδικός
fleet-company-home-port = Λιμένας Νηολόγησης (UN/LOCODE)
fleet-company-brand-color = Εταιρικό Χρώμα
fleet-company-accent-color = Χρώμα Έμφασης
fleet-company-logo = Εταιρικό Λογότυπο (PNG/SVG/WEBP)
fleet-company-logo-upload = Μεταφόρτωση Λογοτύπου
fleet-company-created-toast = Το εταιρικό προφίλ { $name } αποθηκεύτηκε στο τοπικό θησαυροφυλάκιο.

fleet-form-heading = ΤΕΧΝΙΚΑ ΣΤΟΙΧΕΙΑ ΠΛΟΙΟΥ
fleet-field-vessel-name = Όνομα Πλοίου
fleet-field-imo = Αριθμός IMO (7 ψηφία)
fleet-imo-valid = Έγκυρο Mod-10
fleet-imo-invalid = Μη έγκυρο ψηφίο ελέγχου IMO
fleet-field-mmsi = MMSI (9 ψηφία)
fleet-field-flag = Σημαία (ISO-3166)
fleet-field-class-society = Νηογνώμονας
fleet-field-archetype = Αρχέτυπο Γάστρας
fleet-field-loa = Ολικό Μήκος LOA (m)
fleet-field-beam = Πλάτος Beam (m)
fleet-field-draft = Βύθισμα Draft (m)
fleet-field-speed = Υπηρεσιακή Ταχύτητα (kn)
fleet-field-pax = Χωρητικότητα Επιβατών (PAX)
fleet-field-cars = Χωρητικότητα Οχημάτων
fleet-arch-hsc-catamaran = Ταχύπλοο Καταμαράν (HSC)
fleet-arch-ropax-ferry = Επιβατηγό-Οχηματαγωγό Ro-Pax
fleet-arch-monohull-pax = Μονόγαστρο Επιβατηγό
fleet-arch-tug-pilot = Ρυμουλκό / Πλοηγίδα
fleet-arch-cargo-tanker = Φορτηγό / Δεξαμενόπλοιο
fleet-vaulted-heading = ΣΦΡΑΓΙΣΜΕΝΟΣ ΣΤΟΛΟΣ ({ $count })
fleet-vault-sealed-toast = Το πλοίο { $name } (IMO { $imo }) σφραγίστηκε και συνδέθηκε με Υδρόγειο, Γέφυρα & A/B.
fleet-usd-exported-toast = Εξήχθη πακέτο NVIDIA OpenUSD (.usdc) για IMO { $imo }.
fleet-glb-exported-toast = Εξήχθη δυαδικό μοντέλο .GLB για IMO { $imo }.
fleet-seal-validation-err = Απαιτείται εταιρικό προφίλ, έγκυρο 7-ψήφιο IMO και επαληθευμένο μοντέλο 3D.
fleet-size-required-err = Συμπληρώστε πρώτα μήκος, πλάτος και βύθισμα. Δεν δημιουργείται ούτε αποθηκεύεται μοντέλο με επινοημένο μέγεθος.
fleet-seal-missing = Λείπουν για τη σφράγιση: { $items }
fleet-seal-missing-company = εταιρικό προφίλ
fleet-seal-missing-name = όνομα πλοίου
fleet-seal-missing-imo = έγκυρος αριθμός IMO
fleet-seal-missing-size = μήκος, πλάτος και βύθισμα
fleet-seal-missing-model = μοντέλο 3D
fleet-m25-brand-badge = Εταιρικό Επιστολόχαρτο: { $company } ({ $port })

# --- Sadeleştirme: aşamalı gösterim ---
home-more-sections = Όλοι οι χώροι εργασίας και επαλήθευση
route-shoal-where = Ρηχά νερά στα { $nm } NM, ελάχιστο UKC { $ukc } m
route-shoal-jump = Μετακίνηση στο πιο ρηχό σημείο
btn-why = Γιατί;
slot-awaiting-data = Αναμονή δεδομένων ({ $count })
cmd-slot-global-chrome = Δίσκος εργαλείων

# --- Σύνοψη διαδρομής και επίπεδος χάρτης ---
route-panel-title = Σύνοψη διαδρομής
route-panel-distance = Απόσταση
route-panel-distance-value = { $nm } NM
route-panel-distance-why = Μήκος διαδρομής στο δίκτυο θαλάσσιων διαδρόμων. Η ευθεία απόσταση είναι { $direct } NM.
route-panel-duration = Εκτιμώμενος χρόνος
route-panel-duration-value = { $hours } ώρες
route-panel-duration-why = Απόσταση διά την υπηρεσιακή ταχύτητα του πλοίου. Χωρίς επιλεγμένο πλοίο θεωρούνται 20 κόμβοι. Ο χρόνος σε λιμάνι και αναμονής δεν περιλαμβάνεται.
route-panel-straits = Στενά
route-panel-straits-none = Κανένα
route-panel-straits-why = Η διαδρομή περνά από: { $names }.
route-panel-straits-why-none = Η διαδρομή δεν περνά από στενό.
route-panel-margin = Ελάχιστο περιθώριο νερού
route-panel-margin-value = { $m } m στα { $nm } NM
route-panel-need-vessel = Επιλέξτε πλοίο
route-panel-need-draft = Λείπει το βύθισμα
route-panel-margin-why = Νερό κάτω από την καρίνα. Με επιλεγμένο πλοίο υπολογίζονται το βύθισμα και η καθίζηση λόγω ταχύτητας. Η καμπύλη βάθους είναι εκτίμηση μοντέλου, όχι χάρτης μέτρησης.
route-panel-margin-jump = Μετάβαση σε αυτό το σημείο
route-panel-warnings = Προειδοποιήσεις
route-panel-warnings-value = { $critical } κρίσιμες, { $caution } προσοχή
route-panel-warnings-none = Καμία προειδοποίηση
route-panel-warnings-why = Κρίσιμο: περιθώριο κάτω από 1,3 m. Προσοχή: κάτω από 3 m. Βασίζεται σε εκτίμηση μοντέλου· για ναυσιπλοΐα δείτε επίσημο χάρτη.
route-flat-title = Ο τρισδιάστατος χάρτης δεν άνοιξε
route-flat-note = Η διαδρομή εμφανίζεται ως επίπεδο σχέδιο. Ακτογραμμή και βάθος δεν υπάρχουν σε αυτή την προβολή.
route-flat-retry = Δοκιμάστε ξανά τον 3Δ χάρτη
route-flat-aria = Επίπεδο σχέδιο της διαδρομής από { $from } προς { $to }

# --- Αρχική: φόρμα διαδρομής και Ρωτήστε το CAELUS ---
home-route-same-port = Το λιμάνι αναχώρησης και άφιξης δεν μπορεί να είναι ίδιο
home-ask-title = Ρωτήστε το CAELUS
home-ask-open-full = Πλήρης προβολή
home-ask-lead = Απαντά για λιμάνια, πλοία, καιρό και διαδρομές και δείχνει την πηγή κάθε απάντησης.
home-ask-lead-route = Η διαδρομή { $from } → { $to } στέλνεται μαζί με την ερώτηση.
home-ask-input-label = Η ερώτησή σας
home-ask-placeholder = Π.χ.: Ποια έγγραφα χρειάζονται για είσοδο σε αυτό το λιμάνι;
home-ask-submit = Ρωτήστε
home-ask-busy = Απάντηση
home-ask-chips-label = Έτοιμες ερωτήσεις
home-ask-chip-straits = Από ποια στενά περνά αυτή η διαδρομή;
home-ask-chip-entry = Τι χρειάζεται για είσοδο στο { $port };
home-ask-chip-weather = Πώς είναι η θάλασσα γύρω από το { $port };
home-ask-chip-entry-generic = Ποια έγγραφα χρειάζονται για είσοδο σε λιμάνι;
home-ask-chip-weather-generic = Πώς είναι σήμερα η θάλασσα γύρω από το Ρότερνταμ;
home-ask-chip-agents-generic = Ποιοι ναυτικοί πράκτορες υπάρχουν στη Σιγκαπούρη;
home-ask-failed = Δεν υπάρχει απάντηση αυτή τη στιγμή. Δοκιμάστε ξανά σε λίγο.
home-ask-source = Πηγή:
home-ask-ungrounded = Χωρίς επαληθευμένα δεδομένα, γενική γνώση
home-ask-from-app = Υπολογισμός του CAELUS
home-ask-why = Γιατί αυτή η απάντηση;
home-ask-why-body = Με την ερώτησή σας στάλθηκαν αυτές οι πληροφορίες οθόνης: { $context }

# CAELUS, the speaking sea
caelus-sea-greeting = Είμαι το CAELUS. Ρωτήστε με ό,τι θέλετε για τη θάλασσα.
caelus-sea-listen = Ακρόαση
caelus-sea-voice-off = Κλείσιμο φωνής
caelus-sea-voice-on = Άνοιγμα φωνής
caelus-sea-no-voice = Αυτή η συσκευή δεν έχει φωνή για αυτή τη γλώσσα. Μπορείτε να διαβάσετε τις απαντήσεις και να ακούσετε τη θάλασσα.
caelus-sea-voice-failed = Η συσκευή δεν μπόρεσε να ξεκινήσει τη φωνή της.
caelus-sea-listening = Σας ακούω.
caelus-sea-mic = Ρωτήστε με τη φωνή σας
caelus-sea-mic-title = Το πρόγραμμα περιήγησης μπορεί να μετατρέπει τη φωνή σας σε κείμενο στον δικό του διακομιστή.
caelus-sea-mic-none = Αυτό το πρόγραμμα περιήγησης δεν δέχεται προφορικές ερωτήσεις. Γράψτε την ερώτησή σας.
caelus-sea-mic-failed = Δεν σας άκουσα.
caelus-sea-placeholder = Γράψτε την ερώτησή σας
caelus-sea-wave = Κύμα {$height} m
caelus-sea-wave-unknown = Άγνωστο ύψος κύματος
caelus-sea-wave-at = {$place} · κύμα {$height} m στα ανοιχτά
caelus-sea-wave-unknown-at = {$place} · άγνωστο ύψος κύματος
caelus-sea-roughest = Η πιο άγρια θάλασσα τώρα, {$height} m · {$place}
caelus-sea-more = Κυλήστε για τη συνέχεια
caelus-kahin-trigger = Τι θα χαλάσει το σχέδιό μου;
caelus-kahin-cancel = Ακύρωση
caelus-kahin-ask-other = Ρωτήστε κάτι άλλο
caelus-kahin-back-route = Επιστροφή στη διαδρομή
caelus-kahin-delay-margin = περιθώριο καθυστέρησης
caelus-kahin-water-margin = περιθώριο νερού
caelus-kahin-wave-margin = περιθώριο κύματος
caelus-kahin-cert-margin = περιθώριο πιστοποιητικού
caelus-kahin-show-breaking = Δείξε τη θάλασσα {$height} m που χαλάει το σχέδιο
caelus-kahin-return-arrival = Επιστροφή στη θάλασσα άφιξης {$height} m
caelus-kahin-preset-before = {$hours} ώ πριν
caelus-kahin-preset-arrival = Στην άφιξη
caelus-kahin-preset-after = {$hours} ώ μετά
caelus-kahin-eta-input = Εκτιμώμενη ώρα άφιξης (UTC)
caelus-kahin-eta-apply = Ορισμός άφιξης
caelus-kahin-eta-estimate = Εκτιμώμενη άφιξη · {$eta}
caelus-kahin-breaking-wave-at = {$place} · κύμα {$height} m που χαλάει το σχέδιο
world-stage-rise = Άνοδος στον κόσμο
world-height-aria = Ύψος
world-height-planet = Πλανήτης
world-height-sea = Θάλασσα
world-height-port = Λιμάνι
world-height-ship = Πλοίο
world-height-horizon = Ορίζοντας

