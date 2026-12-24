# CAELUS OS — French (fr-FR) Project Fluent Localization Bundle
# Zero-Missing Parity | WCAG AAA Corporate Maritime Terminology

# --- Core Fail-Closed & Provenance ---
status-no-data = AUCUNE DONNÉE
btn-provenance = PREUVE
btn-close = FERMER
btn-reset = RÉINITIALISER
btn-upload = CHOISIR UN FICHIER
status-unselected = NON SÉLECTIONNÉ
status-loading-module = CHARGEMENT DU MODULE...
status-loading-drawer = CHARGEMENT DU VOLET...

# --- CARBON Typed Diagnostics (CaelusDiagnostic) ---
diag-fail-closed-data-missing = En attente de données locales vérifiées (Verrouillage sûr).
diag-z3-berth-loa-exceeded = Longueur maximale de quai dépassée ({ $port_unlocode }) : IMO { $vessel_imo } ({ $vessel_loa_m } m > { $berth_max_loa_m } m).
diag-colreg-rule19-visibility = Alerte visibilité réduite COLREG Règle 19 : { $visibility_nm } NM (< { $threshold_nm } NM). Vitesse de sécurité recommandée : { $recommended_safe_speed_kn } kn.
diag-z3-ukc-insufficient = Pied de pilote (UKC) insuffisant ({ $corridor }) : { $effective_ukc_m } m < { $required_ukc_m } m.
diag-z3-draft-exceeded = Tirant d'eau supérieur à la profondeur du quai ({ $port_unlocode }) : { $vessel_draft_m } m > { $max_depth_m } m.
diag-z3-sat-cleared = Contraintes de sécurité et de poste à quai vérifiées ({ $corridor }).
diag-z3-unknown-rejected = État indéterminé rejeté par le vérificateur — verrouillage sûr actif.
diag-z3-ukc-below-minimum = Le pied de pilote effectif ({ $effective_ukc_m } m) à { $port_unlocode } est inférieur au minimum requis ({ $required_min_ukc_m } m).
diag-stcw-double-watch-required = Limite de fatigue de quart STCW dépassée ({ $daily_nav_hours } h > { $stcw_limit_hours } h) : au moins 2 quarts passerelle sont requis.
diag-vault-hash-tamper-detected = ALTÉRATION DU COFFRE DÉTECTÉE ({ $record_id }) : Empreinte attendue { $expected_sha256 }, observée { $actual_sha256 }. Arrêt sécurisé.
diag-lean4-proof-rejected = PREUVE LEAN 4 REJETÉE ({ $theorem_name }) : La proposition ({ $proposal_sha256 }) a échoué à la vérification formelle du noyau. Mutation bloquée.
diag-lean4-kernel-timeout = DÉLAI NOYAU LEAN 4 DÉPASSÉ ({ $theorem_name }) : La vérification de preuve a dépassé la limite de { $timeout_ms } ms. Verrouillage sécurisé.
diag-crypto-signature-invalid = SIGNATURE CRYPTOGRAPHIQUE INVALIDE ({ $record_id }) : Échec de la vérification Ed25519 F* à la hauteur Merkle { $merkle_height }.
diag-tla-trace-invariant-breach = VIOLATION D'INVARIANT DE TRACE TLA+ ({ $invariant_name }) : L'étape { $state_step } a violé la spécification formelle du protocole.
diag-spark-berth-ukc-rejected = REJET DE SÉCURITÉ POSTE ADA SPARK (IMO { $vessel_imo }, { $port_unlocode }) : Le pied de pilote ({ $effective_ukc_mm } mm) ou le gabarit viole le minimum ({ $min_ukc_mm } mm).
diag-spark-colreg19-rejected = REJET ADA SPARK RIPAM RÈGLE 19 ({ $visibility_mnm } mNM) : La vitesse ({ $safe_speed_ckn } ckn) dépasse le plafond de visibilité réduite (0.85 × { $rec_speed_ckn } ckn).
diag-spark-imo-checkdigit-invalid = REJET CHIFFRE DE CONTRÔLE OMI ADA SPARK ({ $imo_candidate }) : Échec de la vérification modulo-10.
diag-daemon-disconnected = SERVICE EN ATTENTE
diag-daemon-connected = 127.0.0.1:8787 • { $transport } • { $count ->
    [one] 1 ENREGISTREMENT
   *[other] { $count } ENREGISTREMENTS
}
diag-airgap-enforced = ISOLEMENT
diag-airgap-open = RÉSEAU OUVERT

# --- Persistent 48px Command Header & Breadcrumbs ---
header-region-aria = Barre globale de commande et télémétrie
header-brand-wordmark = CAELUS
header-brand-tagline = COMMANDEMENT MARITIME
header-corridor-label = CORRIDOR
header-distance-label = DISTANCE
header-imo-label = IMO
header-vram-title = Cible mémoire GPU : < { $target } MiB (Plafond { $budget } MiB) · Basculer HUD d'audit
header-freshness-live = DIRECT · { $age }
header-freshness-stale = CACHE · { $age }
header-freshness-4d = TRACE 4D · HORS LIGNE
header-freshness-live-title = Flux de télémétrie en direct
header-freshness-stale-title = Télémétrie en cache ou différée ({ $age })
header-freshness-4d-title = Mode relecture de traversée 4D hors ligne
header-redaction-active = MASQUÉ
header-redaction-idle = SHIFT+P
header-redaction-title = Masquer les secrets commerciaux (Shift+P)
header-board-mode = CONSEIL
header-board-title = Mode Présentation Conseil d'Administration
header-hud-label = HUD
header-hud-title = Moniteur d'audit en direct (FPS / Mémoire / GPU / Réseau)
header-cmd-label = Accès rapide
header-cmd-title = Accès rapide (Ctrl+K)
header-daemon-aria = Sceau de provenance du coffre local
header-lang-title = Langue de l'interface et des rapports (TR / EN / EL / FR)
breadcrumb-aria = Fil d'Ariane port et navire
breadcrumb-port-authority = Autorité Portuaire
breadcrumb-coastal-facility = Installation Côtière
breadcrumb-berth = Poste à Quai
breadcrumb-vessel = Navire
breadcrumb-unassigned-authority = Aucun port choisi
breadcrumb-unassigned-facility = Terminal en Attente
breadcrumb-unassigned-berth = Quai en Attente
breadcrumb-unassigned-vessel = Aucun navire choisi

# --- Left Collapsible Navigation Rail (56px <-> 240px) ---
rail-aria = Navigation Principale de l'Espace de Travail
rail-expand = Déplier la barre latérale
rail-collapse = Replier la barre latérale
rail-more = Plus
rail-section-plan = Planifier
rail-section-watch = Surveiller
rail-section-ports = Ports
rail-section-reports = Rapports
rail-section-lab = Laboratoire
rail-domain-globe = Globe 3D/4D & Passerelle
rail-domain-fleet = Flotte & Studio 360°
rail-domain-ports-authorities = Ports & Autorités
rail-domain-manifests-commercial = Manifestes & Commercial
rail-domain-executive-finance = Direction & Finance
rail-domain-local-vault = Coffre Local & Noyau CAELUS

# --- Role Profiles (M47) ---
role-group-aria = Profil de rôle opérationnel
role-executive = Direction
role-bridge = Opérations / Capitaine
role-compliance = Conformité / Classe

# --- Slot Headings & Contextual Inspector Drawer ---
slot-show-all-roles = Afficher tous les rôles ({ $visible }/{ $total })
slot-role-filtered = Filtre de rôle : { $role } ({ $visible }/{ $total })
slot-chrome-title = Barre Globale et Espace de Travail
slot-bridge-inspector-title = Inspecteur Contextuel Passerelle
slot-bridge-inspector-toggle = Inspecteur Passerelle
slot-bridge-inspector-resize-aria = Redimensionner le volet d'inspection droit
slot-ports-title = Modules Ports, Agences et Autorités
slot-ports-subtitle = Douanes, droits portuaires, agences et contrats liés à la paire UN/LOCODE active
slot-manifests-title = Manifestes, Passagers et Opérations Commerciales
slot-manifests-subtitle = Confort à bord, remplissage, embarquement et rendement tarifaire de la traversée active
slot-executive-title = Direction, Finance et Faisabilité de Flotte
slot-executive-subtitle = Service de dette, trésorerie 90 j, écart CSV, sensibilité tornado et comparaison A/B
slot-vault-title = Mémoire d'Entreprise, Coffre Local & Noyau CAELUS

# --- Provenance Popover ---
prov-dialog-aria = Vérification de source et traçabilité des données
prov-seal-heading = SCEAU DE PROVENANCE • { $tier }
prov-status-label = STATUT
prov-status-fresh = FRAIS (VÉRIFIÉ)
prov-status-stale = OBSOLÈTE (TTL DÉPASSÉ)
prov-uri-label = URI
prov-utc-label = UTC
prov-sha-label = SHA-256
prov-lineage-heading = CHAÎNE DE CALCUL

# --- Command Palette OS (Ctrl+K Fuzzy Search) ---
cmd-dialog-aria = Palette de commandes CAELUS
cmd-search-aria = Rechercher un port, navire, module ou action
cmd-search-placeholder = Rechercher un port, un navire (IMO) ou un écran (Ctrl+K)
cmd-airgap-btn = ISOLEMENT : { $state }
cmd-airgap-locked = VERROUILLÉ
cmd-airgap-open = OUVERT
cmd-privacy-btn = VOILE DE CONFIDENTIALITÉ (SHIFT+P)
cmd-close-btn = FERMER (ESC)
cmd-section-modules = MODULES OPÉRATIONNELS (M01–M50)
cmd-section-ports = PORTS (UN/LOCODE)
cmd-section-vessels = NAVIRES IMMATRICULÉS (IMO)
cmd-section-actions = ACTIONS RAPIDES
cmd-section-vault = ENREGISTREMENTS DU COFFRE LOCAL
cmd-daemon-unreachable = Service local CAELUS (127.0.0.1:8787) inaccessible — index hors ligne actif.
cmd-no-results = Aucun port, navire IMO, module ou dossier correspondant.
cmd-action-lock-toggle = Basculer le Verrouillage du Plan (M48)
cmd-action-copy-5line = Copier la Synthèse 5 Lignes (M46)
cmd-action-print-a4 = Imprimer la Synthèse Direction A4 (M25)
cmd-action-print-auth = Imprimer le Dossier Technique Autorités (M31)
cmd-action-cycle-lang = Changer de Langue (TR / EN / EL / FR)

# --- Local Offline File Dropzones (M38 & M45) ---
dropzone-m38-prompt = Déposez ou choisissez un fichier local JSON ou métadonnées PDF de contrat d'agence
dropzone-m38-loaded = Chargé : { $filename } • Échéance : { $expiry } • SLA : { $sla } j
dropzone-m38-invalid = Fichier de contrat invalide — JSON/PDF contenant `expiryDateIso` (YYYY-MM-DD) requis.
dropzone-m45-prompt = Déposez ou choisissez un fichier CSV local de traversées réalisées
dropzone-m45-loaded = Chargé : { $filename } • { $rows } lignes • Écart moyen : { $variance } %
dropzone-m45-invalid = Fichier CSV invalide — au moins 1 ligne numérique d'écart est requise.
dropzone-clear = EFFACER

# --- Charts (SensitivityTornadoChart & AbSplitComparePanel) ---
chart-tornado-title = Graphique Tornado de Sensibilité (Choc ±15 %)
chart-tornado-empty-title = GRAPHIQUE TORNADO DE SENSIBILITÉ
chart-tornado-empty-hint = Sélectionnez des ports de départ/arrivée et un navire pour analyser la sensibilité.
chart-tornado-most-fragile = Variable la plus sensible
chart-tornado-base-margin = MARGE DE BASE
chart-tornado-driver-load = Taux de Remplissage (±15 %)
chart-tornado-driver-fare = Tarif Billet Moyen (±15 %)
chart-tornado-driver-fuel = Prix Unitaire du Carburant (±15 %)
chart-tornado-driver-dues = Droits Portuaires (±15 %)
chart-tornado-driver-ets = Coût Carbone EU ETS (±15 %)
chart-ab-title = Comparaison A/B (Écart Instantané Δ Deux Navires)
chart-ab-select-aria = Navire de Comparaison B
chart-ab-select-placeholder = Choisir le Navire B (IMO)...
chart-ab-col-metric = INDICATEUR
chart-ab-col-delta = Δ (B − A)
chart-ab-row-draft = Tirant d'Eau
chart-ab-row-pax = Capacité Passagers
chart-ab-row-duration = Durée Aller Simple
chart-ab-row-fuel = Coût Carburant Aller Simple

# --- Units ---
unit-score-100 = /100
unit-eur-nm = €/NM
unit-min = min
unit-eur = €
unit-pct = %
unit-eur-day = €/j
unit-days-yr = j/an
unit-hours-day = h/j
unit-nm = NM
unit-days = jours
unit-records = dossiers
unit-vhf = VHF Ch
unit-kn = kn
unit-eur-yr = €/an
unit-m-ukc = m UKC
unit-fal = Formulaires FAL
unit-pax-leg = PAX/trajet
unit-a4-page = Page A4
unit-eur-yr-risk = €/an risque
unit-pts-threshold = pts seuil
unit-eur-yr-net = €/an net
unit-m-loa = m LOA
unit-vault-rec = archives
unit-jurisdictions = juridictions
unit-data-nodes = nœuds
unit-pax-day = PAX/j
unit-langs = langues actives
unit-m-depth = m prof.
unit-scenarios = scénarios
unit-notes = notes
unit-live-src = source active
unit-pct-local = % local
unit-pct-var = % écart
unit-lines = lignes
unit-role-profiles = profils
unit-steps = étapes
unit-line = ligne
unit-locked = VERROUILLÉ
unit-open = OUVERT

# --- 50 Vision Modules (M01–M50) ---
mod-m01-title = Indice de Confort Passagers à Bord
mod-m01-sub = Score de confort en temps réel selon la houle (Hs) et la longueur LOA
mod-m01-detail = Houle { $wave } m • LOA { $loa } m
mod-m01-wait = Corridor et navire IMO requis

mod-m02-title = Note Confort Familles & Seniors
mod-m02-sub = Accélérations et accès passerelle (pénalité houle -12 pts)
mod-m02-detail-calm = Profil de traversée calme
mod-m02-detail-assist = Assistance salon complémentaire recommandée
mod-m02-wait = Aucun navire sélectionné

mod-m03-title = Valeur Tarifaire par Mille Nautique
mod-m03-sub = Tarif passager moyen rapporté au mille nautique (EUR/NM)
mod-m03-detail = { $origin } → { $dest } ({ $dist } NM)
mod-m03-wait = Aucun corridor UN/LOCODE sélectionné

mod-m04-title = Durée de Traversée & Profil Solaire
mod-m04-sub = Durée aller simple et balayage dynamique de latitude
mod-m04-detail = Latitude { $lat1 }° → { $lat2 }°
mod-m04-wait = Coordonnées du corridor absentes

mod-m05-title = Flux Piétons Terminal & Temps d'Escale
mod-m05-sub = Temps d'acheminement porte-à-quai dans la fenêtre d'escale
mod-m05-detail = Rotation terminaux { $origin } & { $dest }
mod-m05-wait = Données portuaires attendues

mod-m06-title = Devis Groupe Tour-Opérateur (30 PAX)
mod-m06-sub = Tarif de référence pour groupe de 30 passagers (-12 % volume)
mod-m06-detail = Cotation aller simple 30 PAX
mod-m06-wait = Route et navire requis

mod-m07-title = Carte de Remplissage vs Seuil de Rentabilité
mod-m07-sub = Taux de remplissage cible comparé au seuil d'équilibre
mod-m07-detail = Seuil de rentabilité : { $bep } %
mod-m07-wait = Corridor non évalué

mod-m08-title = Sensibilité Annulation & Remboursement 6 %
mod-m08-sub = Réserve de remboursement de 6 % liée à la météo ou aux horaires
mod-m08-detail = Exposition sur le chiffre d'affaires journalier brut
mod-m08-wait = Aucune donnée de revenus

mod-m09-title = Durée d'Embarquement Bagages & Véhicules
mod-m09-sub = Estimation selon le flux passagers et la rampe Ro-Ro
mod-m09-detail-roro = Capacité Ro-Ro : { $cars } véhicules
mod-m09-detail-pax = Passagers uniquement (sans rampe Ro-Ro)
mod-m09-wait = Aucun navire sélectionné

mod-m10-title = Compte à Rebours Saison d'Exploitation
mod-m10-sub = Densité saisonnière sur 215 jours d'exploitation par an
mod-m10-detail = Calendrier annuel { $origin }-{ $dest }
mod-m10-wait = Corridor actif attendu

mod-m11-title = Fatigue Équipage STCW & Double Quart
mod-m11-sub = Charge journalière passerelle vs repos STCW (>11 h double quart)
mod-m11-detail-ok = Conforme au repos minimal STCW 10 h
mod-m11-detail-warn = Équipage en double quart requis
mod-m11-wait = Plan de traversée absent

mod-m12-title = Risque d'Accostage Vent & Houle
mod-m12-sub = Indice combiné de difficulté d'accostage (vent traversier + houle)
mod-m12-detail = Vent { $wind } kn • Houle { $wave } m
mod-m12-wait = Aucun port sélectionné

mod-weather-unknown = Pas de données météo
mod-m13-title = Visibilité & Bandeau Brouillard COLREG Règle 19
mod-m13-sub = Suivi du seuil de visibilité réduite (<2,0 NM)
mod-m13-detail-clear = Bonne visibilité — veille radar nominale
mod-m13-detail-fog = Visibilité réduite — radar + signaux sonores
mod-m13-wait = Route requise

mod-m14-title = Minuterie de Soutage Carburant
mod-m14-sub = Intervalle estimé en jours entre soutages selon la consommation
mod-m14-detail = Consommation par rotation : { $fuelKg } kg
mod-m14-wait = Profil carburant absent

mod-m15-title = Carnet Mémoire Portuaire du Commandant
mod-m15-sub = Notes d'approche et de quai synchronisées au coffre local
mod-m15-detail-ok = Dossier local : { $inbox }
mod-m15-wait = SERVICE EN ATTENTE (127.0.0.1:8787)

mod-m16-title = Fiche Urgence MRCC & VHF Canal 16
mod-m16-sub = Coordination MRCC bilatérale et veille VHF Canal 16
mod-m16-detail = Paire de pays : { $c1 } ↔ { $c2 } MRCC
mod-m16-wait = Paire UN/LOCODE dynamique requise

mod-m17-title = Vitesse de Sécurité Gros Temps (0,85x)
mod-m17-sub = Réduction de vitesse pour limiter slamming et surconsommation
mod-m17-detail = Nominale { $nominal } kn → Vitesse sécurité (-15 %)
mod-m17-wait = Profil de vitesse absent

mod-m18-title = Visite de Classe & Budget Cale Sèche
mod-m18-sub = Réserve annuelle société de classification et arrêt technique
mod-m18-detail = IMO { $imo } • Classe : { $society }
mod-m18-wait = Aucun navire IMO sélectionné

mod-m19-title = Marge UKC de Navigation Nocturne
mod-m19-sub = Pied de pilote effectif comparé au seuil minimal nocturne
mod-m19-detail = UKC minimal requis : { $minUkc } m
mod-m19-wait = Profil bathymétrique attendu

mod-m20-title = Pack Conformité Autorité Portuaire IMO FAL 1–7
mod-m20-sub = Liste de préparation des formulaires IMO FAL 1 à 7
mod-m20-detail = { $origin } → { $dest } (IMO { $imo })
mod-m20-wait = Route et navire IMO requis

mod-m21-title = Plan de Prêt Bancaire & Excédent Net
mod-m21-sub = Capacité annuelle de service de dette après réserves de classe
mod-m21-detail = 215 jours d'exploitation − maintenance annuelle
mod-m21-wait = Route et navire requis

mod-m22-title = Simulateur de Répartition Actionnariale
mod-m22-sub = Distribution nette annuelle estimée pour une part de { $share } %
mod-m22-detail = Quote-part sélectionnée : { $share } %
mod-m22-action-60 = PASSER À 60 %
mod-m22-action-50 = PASSER À 50 %

mod-m23-title = Besoin en Fonds de Roulement 90 Jours
mod-m23-sub = Coussin de trésorerie 90 j (carburant, droits portuaires, ETS, maintenance)
mod-m23-detail = Réserve de trésorerie de démarrage 90 jours
mod-m23-wait = Données financières manquantes

mod-m24-title = Seuil d'Équilibre Affrètement vs Acquisition
mod-m24-sub = Passagers d'équilibre requis par traversée
mod-m24-detail = Remplissage d'équilibre : { $bep } %
mod-m24-wait = Route attendue

mod-m25-title = Synthèse Investisseur 1 Page (A4 Blanc)
mod-m25-sub = Impression A4 institutionnelle avec sceau cryptographique SHA-256
mod-m25-detail = Impression directe en mise en page A4 épurée
mod-m25-action = IMPRIMER A4
mod-m25-toast = Synthèse investisseur A4 transmise à l'impression.

mod-m26-title = Bouclier EBITDA Choc Carburant / Change 15 %
mod-m26-sub = Exposition annuelle EBITDA à un choc coûts carburant/devises de 15 %
mod-m26-detail = Prix de base carburant : { $fuelPrice } €/tonne

mod-m27-title = Budget de Lancement Nouvelle Ligne
mod-m27-sub = Dépôt droits portuaires 30 j + 18 % mobilisation de classe
mod-m27-detail = Postes d'ouverture { $origin } → { $dest }
mod-m27-wait = Aucun corridor sélectionné

mod-m28-title = Feuille de Route Extension de Flotte
mod-m28-sub = Seuil d'ajout d'un second navire (distance à 82 % de remplissage)
mod-m28-detail-triggered = Seuil de capacité 2e navire DÉPASSÉ
mod-m28-detail-band = Dans la plage de capacité mono-navire
mod-m28-wait = Données de remplissage absentes

mod-m29-title = Référence Assurance H&M + P&I
mod-m29-sub = Estimation annuelle corps et P&I indexée sur la longueur LOA
mod-m29-detail = IMO { $imo } • LOA { $loa } m
mod-m29-wait = Aucun navire IMO sélectionné

mod-m30-title = Suivi d'Objectif Revenu Net Annuel
mod-m30-sub = Projection annuelle d'encaissement net sur 6 canaux
mod-m30-detail = Commission moyenne canaux : { $comm } %
mod-m30-wait = Modèle commercial attendu

mod-m31-title = Dossier Technique Autorités (Masqué)
mod-m31-sub = Dossier portuaire purement technique sans EBITDA, marges ni commissions
mod-m31-detail = Données techniques seules sous Shift+P (Tirant { $draft } m)
mod-m31-wait = Corridor et navire requis
mod-m31-action = IMPRIMER TECHNIQUE
mod-m31-toast = Dossier technique purgé des secrets commerciaux prêt à imprimer.

mod-m32-title = Fiche de Performance des Agences
mod-m32-sub = Registres d'agences vérifiés issus du coffre local
mod-m32-detail = Requête coffre { $origin } / { $dest }
mod-m32-wait = Code portuaire attendu

mod-m33-title = Prévision File Douanes & Passeports
mod-m33-sub = Temps d'attente estimé selon régime frontalier et flux passagers
mod-m33-detail-intl = Passage international ({ $c1 } → { $c2 })
mod-m33-detail-dom = Ligne nationale de cabotage ({ $c1 })
mod-m33-wait = Aucun corridor sélectionné

mod-m34-title = Calendrier Horaire & Jours Fériés Bilatéral
mod-m34-sub = Appariement dynamique des juridictions ISO-3166 départ/arrivée
mod-m34-detail = { $c1 } ({ $origin }) ↔ { $c2 } ({ $dest })
mod-m34-wait = Paire de pays attendue

mod-m35-title = Comparatif Quotidien des Droits Portuaires
mod-m35-sub = Total journalier quai, phares et pilotage
mod-m35-detail = Droits cumulés { $origin } + { $dest }
mod-m35-wait = Route non évaluée

mod-m36-title = Repères Événements & Festivals Régionaux
mod-m36-sub = Pics de demande issus des calendriers locaux CSV/ICS
mod-m36-detail = Déposez vos calendriers CSV/ICS locaux dans le dossier inbox

mod-m37-title = Briefing Municipalité & Autorités Locales
mod-m37-sub = Flux passagers quotidien estimé et impact économique côtier
mod-m37-detail = { $originName } ↔ { $destName }
mod-m37-wait = Route attendue

mod-m38-title = Suivi d'Échéance Contrats d'Agence
mod-m38-sub = Renouvellement et préavis SLA (Verrouillage sûr fichier local)
mod-m38-wait = Chargez un fichier JSON/PDF de contrat local pour activer (AUCUNE DONNÉE)

mod-m39-title = Export Tarifaire Passagers Quadrilingue
mod-m39-sub = Feuille tarifaire et horaires synchronisés TR / EN / EL / FR
mod-m39-detail = Tarif actif : { $fare } € • 4 modèles linguistiques prêts
mod-m39-wait = Suite quadrilingue TR / EN / EL / FR active

mod-m40-title = Notes Soutage & Profondeur Minimale Portuaire
mod-m40-sub = Profondeur minimale disponible aux postes départ et arrivée
mod-m40-detail = { $origin } ({ $d1 } m) / { $dest } ({ $d2 } m)
mod-m40-wait = Données de profondeur attendues

mod-m41-title = Dossier Scénario & Sélecteur de Plan Actif
mod-m41-sub = Étiquette du scénario actif et versionnage local
mod-m41-label = SCÉNARIO
mod-m41-detail = Dossier actif : { $name }

mod-m42-title = Volet Notes de Décision d'Équipe
mod-m42-sub = Justification horodatée des paramètres scellée en mémoire de session
mod-m42-btn = NOTES ({ $count })
mod-m42-placeholder = Saisir la justification de décision...
mod-m42-aria = Saisie de note de décision
mod-m42-seal-btn = SCELLER LA NOTE
mod-m42-toast = Note de décision scellée au journal du scénario.
mod-m42-empty = Aucune note de décision enregistrée pour le moment.

mod-m43-title = Briefing Opérationnel Matinal 60 s
mod-m43-sub = Corridor actif, état du vent et vérification du service local
mod-m43-btn = BRIEF 60S
mod-m43-detail = { $origin }→{ $dest } • Vent { $wind } kn
mod-m43-wait = Le briefing s'active dès qu'un corridor est sélectionné

mod-m44-title = Journal Vocal de Pont Hors Ligne
mod-m44-sub = Journal vocal 100 % local sans appel externe
mod-m44-btn = NOTE VOCALE
mod-m44-detail = Conforme isolement — zéro appel vocal externe
mod-m44-toast = Journal vocal de pont hors ligne ouvert.

mod-m45-title = Écart Traversées Planifiées vs Réelles (CSV)
mod-m45-sub = Calcul déterministe d'écart à partir du CSV local réalisé (Verrouillage sûr)
mod-m45-wait = Chargez le CSV local de traversées réalisées (AUCUNE DONNÉE)

mod-m46-title = Copie Synthèse Opérationnelle 5 Lignes
mod-m46-sub = Copie corridor, IMO, UKC, marge journalière et verrouillage en 1 clic
mod-m46-btn = 5 LIGNES
mod-m46-toast = Synthèse exécutive 5 lignes copiée dans le presse-papiers.

mod-m47-title = Sélecteur de Profil de Rôle Opérationnel
mod-m47-sub = Filtre d'affichage Direction / Passerelle / Conformité

mod-m48-title = Verrouillage du Plan (Protection)
mod-m48-sub = Verrouille les paramètres validés contre toute modification accidentelle
mod-m48-btn-locked = VERROUILLÉ
mod-m48-btn-open = VERROUILLER
mod-m48-toast-locked = Plan verrouillé — modifications accidentelles bloquées.
mod-m48-toast-open = Plan déverrouillé — édition des paramètres activée.

mod-m49-title = Guide Rapide de Prise en Main (4 Étapes)
mod-m49-sub = UN/LOCODE → Navire IMO → Contrôle 3D/UKC → Impression A4
mod-m49-btn = GUIDE
mod-m49-step1 = 1. Sélectionnez la paire de ports UN/LOCODE de départ et d'arrivée.
mod-m49-step2 = 2. Attribuez un navire IMO vérifié depuis le sélecteur.
mod-m49-step3 = 3. Vérifiez l'UKC et COLREG sur le Globe 3D/4D et l'Inspecteur Passerelle.
mod-m49-step4 = 4. Imprimez la Synthèse A4 Direction ou le Dossier Technique Autorités.

mod-m50-title = Bandeau Calme de Confirmation
mod-m50-sub = Confirmation monochrome sur une ligne sans distraction visuelle
mod-m50-default = Système prêt — enregistrements déterministes locaux cohérents.
mod-m50-test-toast = Opération confirmée — tous les enregistrements locaux sont cohérents.

# --- 4D WGS84 Globe & Timeline Scrubber ---
globe-scrubber-aria = Chronologie de Traversée 4D
globe-scrubber-play = Lire la Traversée 4D
globe-scrubber-pause = Mettre en Pause la Traversée 4D
globe-hlod-lod0 = LOD0 (<1,5 km · Modèle 3D Complet)
globe-hlod-lod1 = LOD1 (1,5–15 km · Coque Instanciée)
globe-hlod-lod2 = LOD2 (>15 km · Chevron Vectoriel)
globe-precision-badge = WGS84 RTE+ds64 (<1 mm)

# --- Fleet Studio, 3D GLB / NVIDIA OpenUSD Room, Ada SPARK & RAPIDS Lakehouse ---
fleet-studio-title = Studio Flotte et Navires 3D
fleet-empty-state = Le coffre de flotte est vide. Créez un profil d'entreprise et ajoutez votre premier navire.
fleet-photo-dropzone = Déposez une photo de profil du navire ici (génération .GLB CPU < 1 s)
fleet-btn-flip-bow = Inverser la Proue (+Z)
fleet-btn-parametric-fallback = Utiliser Coque Paramétrique
fleet-btn-seal-vault = Ajouter à la Flotte et Sceller

studio-tier-cpu = Moteur : CPU-Native INT8 (< 1 s)
studio-tier-tensorrt = Moteur : NVIDIA TensorRT (< 50 ms)
studio-btn-export-usd = Exporter OpenUSD (.usdc)
studio-badge-ada-spark-ok = Porte de Sécurité Ada SPARK : VÉRIFIÉE
studio-badge-rapids-synced = Synthèse Parquet Spark + RAPIDS : PRÊTE

studio-badge-ada-spark-halt = Porte de Sécurité Ada SPARK : ARRÊT SÉCURISÉ
studio-badge-rapids-pending = Synthèse Parquet Spark + RAPIDS : EN ATTENTE
studio-badge-rapids-sync-btn = Synchroniser Parquet
studio-badge-rapids-detail = M07 · M33 · M45 — { $rows } lignes · { $sizeKb } Ko
studio-btn-export-glb = Exporter .GLB
studio-btn-open-globe = Ouvrir sur le Globe 3D
studio-btn-custom-cad = Importer CAO (.glb)
studio-tab-photo-forge = Photo vers .GLB
studio-tab-custom-cad = CAO Personnalisée (.glb)
studio-cad-dropzone = Déposez un fichier CAO .glb ici ou parcourez
studio-forging-progress = Génération de la coque 3D et livrée ({ $tier })...
studio-forge-ready = Modèle 3D vérifié ({ $tris } tris · { $kb } Ko · { $ms } ms)
studio-forge-error = Échec de vérification du modèle 3D.
studio-room-empty-hint = Créez un profil d'entreprise puis déposez une photo de profil ou utilisez la Coque Paramétrique.
studio-cam-iso = Iso
studio-cam-port = Bâbord
studio-cam-starboard = Tribord
studio-cam-bow = Proue
studio-waterline-label = Flottaison Z = 0,00 m · Plan de Sécurité UKC ({ $ukc } m)
studio-dim-loa = LOA { $val } m
studio-dim-beam = LARGEUR { $val } m
studio-dim-draft = TIRANT { $val } m
studio-bow-flipped = Proue +Z Inversée (180°)
studio-bow-standard = Proue +Z Standard
studio-formal-gate-label = Ada SPARK (GNATprove) + Z3/Lean 4
studio-formal-cleared = VALIDÉ
studio-formal-halt = ARRÊT SÉCURISÉ
studio-ed25519-verified = Signature Ed25519 : VÉRIFIÉE
studio-ed25519-pending = Signature Ed25519 : EN ATTENTE
prov-ed25519-label = SIGNATURE ED25519
prov-formal-gate-label = PORTE FORMELLE

fleet-company-heading = PROFIL D'ENTREPRISE
fleet-company-select-aria = Sélectionner un profil d'entreprise
fleet-company-none = Aucun profil d'entreprise sélectionné
fleet-company-new-btn = + Nouvelle Entreprise
fleet-company-save-btn = Enregistrer l'Entreprise
fleet-company-legal-name = Raison Sociale
fleet-company-short-code = Code Court
fleet-company-home-port = Port d'Attache (UN/LOCODE)
fleet-company-brand-color = Couleur de Marque
fleet-company-accent-color = Couleur d'Accent
fleet-company-logo = Logo d'Entreprise (PNG/SVG/WEBP)
fleet-company-logo-upload = Importer Logo
fleet-company-created-toast = Profil d'entreprise { $name } scellé dans le coffre local.

fleet-form-heading = CARACTÉRISTIQUES TECHNIQUES DU NAVIRE
fleet-field-vessel-name = Nom du Navire
fleet-field-imo = Numéro IMO (7 chiffres)
fleet-imo-valid = Mod-10 Valide
fleet-imo-invalid = Chiffre de contrôle IMO invalide
fleet-field-mmsi = MMSI (9 chiffres)
fleet-field-flag = Pavillon (ISO-3166)
fleet-field-class-society = Société de Classification
fleet-field-archetype = Archétype de Coque
fleet-field-loa = Longueur HT LOA (m)
fleet-field-beam = Largeur Beam (m)
fleet-field-draft = Tirant d'Eau Draft (m)
fleet-field-speed = Vitesse de Service (kn)
fleet-field-pax = Capacité Passagers (PAX)
fleet-field-cars = Capacité Véhicules
fleet-arch-hsc-catamaran = Catamaran Grande Vitesse (HSC)
fleet-arch-ropax-ferry = Ferry Ro-Pax
fleet-arch-monohull-pax = Monocoque Passagers
fleet-arch-tug-pilot = Remorqueur / Pilote
fleet-arch-cargo-tanker = Cargo / Pétrolier
fleet-vaulted-heading = COFFRE DE FLOTTE SCELLÉ ({ $count })
fleet-vault-sealed-toast = { $name } (IMO { $imo }) scellé dans le coffre et relié au Globe, Passerelle et Comparaison A/B.
fleet-usd-exported-toast = Paquet NVIDIA OpenUSD (.usdc) exporté pour IMO { $imo }.
fleet-glb-exported-toast = Modèle binaire .GLB exporté pour IMO { $imo }.
fleet-seal-validation-err = Le scellement requiert un profil d'entreprise, un IMO valide à 7 chiffres et un modèle 3D vérifié.
fleet-size-required-err = Saisissez d'abord la longueur, la largeur et le tirant d'eau. Aucun modèle n'est créé ni enregistré avec une taille inventée.
fleet-seal-missing = Il manque pour le scellement : { $items }
fleet-seal-missing-company = profil d'entreprise
fleet-seal-missing-name = nom du navire
fleet-seal-missing-imo = numéro IMO valide
fleet-seal-missing-size = longueur, largeur et tirant d'eau
fleet-seal-missing-model = modèle 3D
fleet-m25-brand-badge = En-tête Entreprise : { $company } ({ $port })

# --- Sadeleştirme: aşamalı gösterim ---
home-more-sections = Tous les espaces de travail et la vérification
route-shoal-where = Eaux peu profondes à { $nm } NM, UKC minimal { $ukc } m
route-shoal-jump = Aller au point le moins profond
btn-why = Pourquoi ?
slot-awaiting-data = En attente de données ({ $count })
cmd-slot-global-chrome = Barre d'outils

# --- Résumé de route et carte plane de secours ---
route-panel-title = Résumé de la route
route-panel-distance = Distance
route-panel-distance-value = { $nm } NM
route-panel-distance-why = Longueur de la route mesurée sur le réseau de voies maritimes. Distance à vol d'oiseau : { $direct } NM.
route-panel-duration = Durée estimée
route-panel-duration-value = { $hours } h
route-panel-duration-why = Distance divisée par la vitesse de service du navire. Sans navire choisi, 20 nœuds sont supposés. Temps au port et d'attente non compris.
route-panel-straits = Détroits
route-panel-straits-none = Aucun
route-panel-straits-why = La route passe par : { $names }.
route-panel-straits-why-none = La route ne passe par aucun détroit.
route-panel-margin = Marge d'eau la plus faible
route-panel-margin-value = { $m } m à { $nm } NM
route-panel-need-vessel = Choisissez un navire
route-panel-need-draft = Tirant d'eau manquant
route-panel-margin-why = Eau restant sous la quille. Avec un navire choisi, son tirant d'eau et l'enfoncement dû à la vitesse sont pris en compte. La courbe de profondeur est une estimation de modèle, pas une carte levée.
route-panel-margin-jump = Aller à ce point
route-panel-warnings = Alertes
route-panel-warnings-value = { $critical } critiques, { $caution } vigilance
route-panel-warnings-none = Aucune alerte
route-panel-warnings-why = Critique : marge sous 1,3 m. Vigilance : sous 3 m. Basé sur une estimation de modèle ; consultez une carte officielle pour la navigation.
route-flat-title = La carte 3D n'a pas pu s'ouvrir
route-flat-note = La route est affichée en tracé plat. Côtes et profondeurs absentes de cette vue.
route-flat-retry = Réessayer la carte 3D
route-flat-aria = Tracé plat de la route de { $from } à { $to }

# --- Accueil : formulaire de route et Demander à CAELUS ---
home-route-same-port = Le port de départ et d'arrivée ne peuvent pas être identiques
home-ask-title = Demander à CAELUS
home-ask-open-full = Vue complète
home-ask-lead = Répond sur les ports, navires, météo et routes, et indique la source de chaque réponse.
home-ask-lead-route = La route { $from } → { $to } est envoyée avec votre question.
home-ask-input-label = Votre question
home-ask-placeholder = Par exemple : Quels documents faut-il pour entrer dans ce port ?
home-ask-submit = Demander
home-ask-busy = Réponse en cours
home-ask-chips-label = Questions prêtes
home-ask-chip-straits = Par quels détroits passe cette route ?
home-ask-chip-entry = Que faut-il pour entrer à { $port } ?
home-ask-chip-weather = Quel est l'état de la mer autour de { $port } ?
home-ask-chip-entry-generic = Quels documents faut-il pour entrer dans un port ?
home-ask-chip-weather-generic = Quel est l’état de la mer autour de Rotterdam aujourd’hui ?
home-ask-chip-agents-generic = Quels agents maritimes y a-t-il à Singapour ?
home-ask-failed = Pas de réponse pour le moment. Réessayez dans un instant.
home-ask-source = Source :
home-ask-ungrounded = Aucune donnée vérifiée, connaissances générales
home-ask-from-app = Calcul propre à CAELUS
home-ask-why = Pourquoi cette réponse ?
home-ask-why-body = Ces informations d'écran ont été envoyées avec votre question : { $context }

# CAELUS, the speaking sea
caelus-sea-greeting = Je suis CAELUS. Demandez-moi ce que vous voulez sur la mer.
caelus-sea-listen = Écouter
caelus-sea-voice-off = Couper la voix
caelus-sea-voice-on = Activer la voix
caelus-sea-no-voice = Cet appareil n’a pas de voix pour cette langue. Vous pouvez lire les réponses et entendre la mer.
caelus-sea-voice-failed = L’appareil n’a pas pu démarrer sa voix.
caelus-sea-listening = Je vous écoute.
caelus-sea-mic = Demander à voix haute
caelus-sea-mic-title = Votre navigateur peut utiliser son propre serveur pour transcrire votre voix.
caelus-sea-mic-none = Ce navigateur n’accepte pas les questions parlées. Écrivez la vôtre.
caelus-sea-mic-failed = Je ne vous ai pas entendu.
caelus-sea-placeholder = Écrivez votre question
caelus-sea-wave = Vagues {$height} m
caelus-sea-wave-unknown = Hauteur des vagues inconnue
caelus-sea-wave-at = {$place} · vagues de {$height} m au large
caelus-sea-wave-unknown-at = {$place} · hauteur des vagues inconnue
caelus-sea-roughest = La mer la plus forte en ce moment, {$height} m · {$place}
caelus-sea-more = Faites défiler pour la suite
caelus-kahin-trigger = Qu’est-ce qui casserait mon plan ?
caelus-kahin-cancel = Annuler
caelus-kahin-ask-other = Poser une autre question
caelus-kahin-back-route = Retour à la route
caelus-kahin-delay-margin = marge de retard
caelus-kahin-water-margin = marge d’eau
caelus-kahin-wave-margin = marge de vagues
caelus-kahin-cert-margin = marge de certificat
caelus-kahin-show-breaking = Montrer la mer de {$height} m qui casse le plan
caelus-kahin-return-arrival = Revenir à la mer d’arrivée de {$height} m
caelus-kahin-preset-before = {$hours} h avant
caelus-kahin-preset-arrival = À l’arrivée
caelus-kahin-preset-after = {$hours} h après
caelus-kahin-eta-input = Heure d’arrivée estimée (UTC)
caelus-kahin-eta-apply = Définir l’arrivée
caelus-kahin-eta-estimate = Arrivée estimée · {$eta}
caelus-kahin-breaking-wave-at = {$place} · vague de {$height} m qui casse le plan
world-stage-rise = Remonter vers le monde
world-height-aria = Hauteur
world-height-planet = Planète
world-height-sea = Mer
world-height-port = Port
world-height-ship = Navire
world-height-horizon = Horizon

