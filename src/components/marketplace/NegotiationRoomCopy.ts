import type { CaelusLocale } from '../../i18n';

export interface NegotiationRoomUiCopy {
  readonly tabLabel: string;
  readonly title: string;
  readonly subtitle: string;
  readonly modeCreateBtn: string;
  readonly modeJoinBtn: string;
  readonly createSectionTitle: string;
  readonly partyANameLabel: string;
  readonly partyANamePlaceholder: string;
  readonly vesselImoLabel: string;
  readonly vesselImoPlaceholder: string;
  readonly vesselNameLabel: string;
  readonly vesselNamePlaceholder: string;
  readonly portLabel: string;
  readonly portPlaceholder: string;
  readonly currencyLabel: string;
  readonly ttlLabel: string;
  readonly ttlOneHour: string;
  readonly ttlOneDay: string;
  readonly ttlThreeDays: string;
  readonly privateLimitsTitle: string;
  readonly privateLimitsNote: string;
  readonly maxTotalLabel: string;
  readonly minTotalLabel: string;
  readonly earliestEtaLabel: string;
  readonly latestEtaLabel: string;
  readonly maxDaysLabel: string;
  readonly isoUtcPlaceholder: string;
  readonly createRoomBtn: string;
  readonly joinSectionTitle: string;
  readonly inviteTokenLabel: string;
  readonly inviteTokenPlaceholder: string;
  readonly partyBNameLabel: string;
  readonly partyBNamePlaceholder: string;
  readonly claimInviteBtn: string;
  readonly inviteCardTitle: string;
  readonly inviteManualNote: string;
  readonly copyInviteBtn: string;
  readonly copiedInviteLabel: string;
  readonly expiresAtLabel: string;
  readonly activeRoomTitle: string;
  readonly refreshRoomBtn: string;
  readonly closeLocalSessionBtn: string;
  readonly rolePartyALabel: string;
  readonly rolePartyBLabel: string;
  readonly statusOpen: string;
  readonly statusLocked: string;
  readonly statusExpired: string;
  readonly counterpartyWaiting: string;
  readonly counterpartyJoinedPrefix: string;
  readonly saveLimitsBtn: string;
  readonly limitPassBadge: string;
  readonly limitBlockedBadge: string;
  readonly offerFormTitle: string;
  readonly offerEtaLabel: string;
  readonly offerDaysLabel: string;
  readonly offerLinesLabel: string;
  readonly addLineBtn: string;
  readonly removeLineBtn: string;
  readonly lineDescPlaceholder: string;
  readonly lineAmountPlaceholder: string;
  readonly offerNotesLabel: string;
  readonly offerNotesPlaceholder: string;
  readonly untrustedNoteFlaggedNotice: string;
  readonly submitOfferBtn: string;
  readonly agreementSectionTitle: string;
  readonly agreementNotReady: string;
  readonly sha256Label: string;
  readonly partyAConfirmed: string;
  readonly partyAPending: string;
  readonly partyBConfirmed: string;
  readonly partyBPending: string;
  readonly confirmDecisionNote: string;
  readonly confirmHashBtn: string;
  readonly lockedBannerTitle: string;
  readonly turnsTitle: string;
}

export const NEGOTIATION_ROOM_COPY: Readonly<Record<CaelusLocale, NegotiationRoomUiCopy>> = {
  tr: {
    tabLabel: 'İki Taraf, Tek Oda',
    title: 'İki Taraf, Tek Oda · İkili Liman Uğrağı Müzakere Odası',
    subtitle:
      'Özel fiyat ve zaman limitleriniz yalnızca kod tarafından denetlenir; karşı tarafa, günlük kaydına veya yapay zekâ istemine asla iletilmez.',
    modeCreateBtn: 'Yeni Oda Aç (Taraf A)',
    modeJoinBtn: 'Davet Bağlantısıyla Katıl (Taraf B)',
    createSectionTitle: 'Yeni Müzakere Odası ve Tek Kullanımlık Bağlantı Oluştur',
    partyANameLabel: 'Taraf A (Armatör / İşletmeci Adı)',
    partyANamePlaceholder: 'Şirket unvanı yazın',
    vesselImoLabel: 'Gemi IMO Numarası (7 Hane)',
    vesselImoPlaceholder: '7 haneli IMO',
    vesselNameLabel: 'Gemi Adı',
    vesselNamePlaceholder: 'Gemi adını yazın',
    portLabel: 'Liman (UN/LOCODE)',
    portPlaceholder: 'Örn. NLRTM',
    currencyLabel: 'Para Birimi',
    ttlLabel: 'Davet Geçerlilik Süresi',
    ttlOneHour: '1 Saat (Tek Kullanımlık)',
    ttlOneDay: '24 Saat (Tek Kullanımlık)',
    ttlThreeDays: '72 Saat (Tek Kullanımlık)',
    privateLimitsTitle: 'Gizli Müzakere Limitleriniz (Kod Kilitli — Karşı Taraf Göremez)',
    privateLimitsNote:
      'Bu limitler ayrı bir kayıtta tutulur ve yalnızca kendi tarafınızda deterministik kod ile doğrulanır.',
    maxTotalLabel: 'Azami Toplam Tutar (Tavan)',
    minTotalLabel: 'Asgari Toplam Tutar (Taban)',
    earliestEtaLabel: 'En Erken Kabul Edilebilir ETA (UTC)',
    latestEtaLabel: 'En Geç Kabul Edilebilir ETA (UTC)',
    maxDaysLabel: 'Azami Rıhtım Günü',
    isoUtcPlaceholder: 'YYYY-AA-GGSS:DD:SSZ (UTC)',
    createRoomBtn: 'Müzakere Odası Oluştur',
    joinSectionTitle: 'Hesapsız Tek Kullanımlık Davet Bağlantısını Kullan',
    inviteTokenLabel: 'Tek Kullanımlık Davet Anahtarı',
    inviteTokenPlaceholder: 'neg_inv_...',
    partyBNameLabel: 'Taraf B (Acente / Karşı Taraf Unvanı)',
    partyBNamePlaceholder: 'Acente veya firma adını yazın',
    claimInviteBtn: 'Daveti Kullan ve Odaya Gir',
    inviteCardTitle: 'Tek Kullanımlık Süreli Karşı Taraf Bağlantısı',
    inviteManualNote:
      'CAELUS kendi başına dışarıya e-posta veya mesaj göndermez. Bağlantıyı kopyalayıp karşı tarafa kendiniz iletin.',
    copyInviteBtn: 'Bağlantıyı Panoya Kopyala',
    copiedInviteLabel: 'Kopyalandı',
    expiresAtLabel: 'Son Geçerlilik',
    activeRoomTitle: 'Canlı Müzakere Odası',
    refreshRoomBtn: 'Odayı Yenile',
    closeLocalSessionBtn: 'Başka Oda Aç',
    rolePartyALabel: 'Rolünüz: Taraf A (Armatör / İşletmeci)',
    rolePartyBLabel: 'Rolünüz: Taraf B (Acente / Karşı Taraf)',
    statusOpen: 'AÇIK · MÜZAKERE SÜRÜYOR',
    statusLocked: 'KİLİTLENDİ · ÇİFT İNSAN ONAYLI BAĞLAYICI METİN',
    statusExpired: 'SÜRESİ DOLDU',
    counterpartyWaiting: 'Karşı taraf henüz tek kullanımlık davet bağlantısını kullanmadı.',
    counterpartyJoinedPrefix: 'Katılan Karşı Taraf:',
    saveLimitsBtn: 'Gizli Limitlerimi Güncelle',
    limitPassBadge: 'Mevcut teklif kendi gizli limitlerinizin içinde.',
    limitBlockedBadge: 'Kod Kilidi: Mevcut teklif kendi gizli limitlerinizi aşıyor (onay engellendi).',
    offerFormTitle: 'Yapılandırılmış Proforma DA ve ETA Teklifi Gönder',
    offerEtaLabel: 'Önerilen ETA (ISO UTC)',
    offerDaysLabel: 'Rıhtım Günü',
    offerLinesLabel: 'Proforma DA Kalemleri',
    addLineBtn: 'Kalem Ekle',
    removeLineBtn: 'Sil',
    lineDescPlaceholder: 'Kalem açıklaması',
    lineAmountPlaceholder: 'Tutar',
    offerNotesLabel: 'Teklif Notu (Güvenilmeyen Düz Metin Olarak Arındırılır)',
    offerNotesPlaceholder: 'İsteğe bağlı operasyon notu yazın',
    untrustedNoteFlaggedNotice:
      'Güvenlik Uyarısı: Bu notta istem enjeksiyonu veya limit sızdırma kalıbı algılandı ve etkisizleştirildi.',
    submitOfferBtn: 'Teklifi Gönder',
    agreementSectionTitle: 'Kanonik Nihai Anlaşma Metni ve Çift Taraf SHA-256 Kilidi',
    agreementNotReady: 'Henüz onaylanacak bir teklif gönderilmedi.',
    sha256Label: 'Kanonik Metin SHA-256 Özeti',
    partyAConfirmed: 'Taraf A SHA-256 Onayladı',
    partyAPending: 'Taraf A Onayı Bekleniyor',
    partyBConfirmed: 'Taraf B SHA-256 Onayladı',
    partyBPending: 'Taraf B Onayı Bekleniyor',
    confirmDecisionNote:
      'Anlaşma yalnızca hem Taraf A hem Taraf B birebir aynı kanonik metin SHA-256 özetini onayladığında bağlayıcı olarak kilitlenir.',
    confirmHashBtn: 'Bu Kanonik Metni ve SHA-256 Özetini Onayla',
    lockedBannerTitle: 'Çift Taraf SHA-256 Doğrulandı — Anlaşma Değiştirilemez Biçimde Kilitlendi',
    turnsTitle: 'Oda İşlem Kaydı',
  },
  en: {
    tabLabel: 'Two Sides, One Room',
    title: 'Two Sides, One Room · Bilateral Port-Call Negotiation Room',
    subtitle:
      'Your private price and time bounds are enforced strictly by deterministic code; they never enter counterparty responses, logs, or model prompts.',
    modeCreateBtn: 'Create Room (Party A)',
    modeJoinBtn: 'Redeem Invite Link (Party B)',
    createSectionTitle: 'Open Negotiation Room & Generate Single-Use Invite Link',
    partyANameLabel: 'Party A (Owner / Operator Legal Name)',
    partyANamePlaceholder: 'Enter company name',
    vesselImoLabel: 'Vessel IMO Number (7 Digits)',
    vesselImoPlaceholder: '7-digit IMO',
    vesselNameLabel: 'Vessel Name',
    vesselNamePlaceholder: 'Enter vessel name',
    portLabel: 'Port (UN/LOCODE)',
    portPlaceholder: 'e.g. NLRTM',
    currencyLabel: 'Currency',
    ttlLabel: 'Invite Link Lifetime',
    ttlOneHour: '1 Hour (Single-Use)',
    ttlOneDay: '24 Hours (Single-Use)',
    ttlThreeDays: '72 Hours (Single-Use)',
    privateLimitsTitle: 'Your Private Negotiation Limits (Code-Enforced — Hidden from Counterparty)',
    privateLimitsNote:
      'Stored in an isolated per-party record and checked strictly in code on your side only.',
    maxTotalLabel: 'Maximum Total Amount (Ceiling)',
    minTotalLabel: 'Minimum Total Amount (Floor)',
    earliestEtaLabel: 'Earliest Acceptable ETA (UTC)',
    latestEtaLabel: 'Latest Acceptable ETA (UTC)',
    maxDaysLabel: 'Maximum Days Alongside',
    isoUtcPlaceholder: 'YYYY-MM-DDTHH:MM:SSZ (UTC)',
    createRoomBtn: 'Create Negotiation Room',
    joinSectionTitle: 'Redeem Accountless Single-Use Invite Link',
    inviteTokenLabel: 'Single-Use Invite Token',
    inviteTokenPlaceholder: 'neg_inv_...',
    partyBNameLabel: 'Party B (Port Agent / Counterparty Name)',
    partyBNamePlaceholder: 'Enter agency or firm name',
    claimInviteBtn: 'Redeem Invite & Enter Room',
    inviteCardTitle: 'Single-Use Expiring Counterparty Invite Link',
    inviteManualNote:
      'CAELUS never sends external emails or messages automatically. Copy this link and share it with the counterparty yourself.',
    copyInviteBtn: 'Copy Invite Link',
    copiedInviteLabel: 'Copied to Clipboard',
    expiresAtLabel: 'Expires',
    activeRoomTitle: 'Live Negotiation Room',
    refreshRoomBtn: 'Refresh Room',
    closeLocalSessionBtn: 'Switch Room',
    rolePartyALabel: 'Your Role: Party A (Principal / Owner)',
    rolePartyBLabel: 'Your Role: Party B (Agent / Counterparty)',
    statusOpen: 'OPEN · NEGOTIATING',
    statusLocked: 'LOCKED · DUAL HUMAN SHA-256 CONFIRMED',
    statusExpired: 'EXPIRED',
    counterpartyWaiting: 'Counterparty has not yet redeemed the single-use invite link.',
    counterpartyJoinedPrefix: 'Counterparty Joined:',
    saveLimitsBtn: 'Update My Private Limits',
    limitPassBadge: 'Current offer satisfies your private limits.',
    limitBlockedBadge: 'Code Gate: Current offer violates your private limits (confirmation blocked).',
    offerFormTitle: 'Submit Structured Proforma DA & ETA Offer',
    offerEtaLabel: 'Proposed ETA (ISO UTC)',
    offerDaysLabel: 'Days Alongside',
    offerLinesLabel: 'Proforma DA Line Items',
    addLineBtn: 'Add Line',
    removeLineBtn: 'Remove',
    lineDescPlaceholder: 'Line description',
    lineAmountPlaceholder: 'Amount',
    offerNotesLabel: 'Offer Note (Sanitized as Untrusted Plain Text)',
    offerNotesPlaceholder: 'Optional operational note',
    untrustedNoteFlaggedNotice:
      'Security Notice: Prompt-injection or limit-extraction pattern detected in note and neutralized.',
    submitOfferBtn: 'Submit Offer',
    agreementSectionTitle: 'Canonical Final Agreement Text & Dual SHA-256 Lock',
    agreementNotReady: 'No offer has been submitted for confirmation yet.',
    sha256Label: 'Canonical Text SHA-256 Digest',
    partyAConfirmed: 'Party A Confirmed SHA-256',
    partyAPending: 'Awaiting Party A Confirmation',
    partyBConfirmed: 'Party B Confirmed SHA-256',
    partyBPending: 'Awaiting Party B Confirmation',
    confirmDecisionNote:
      'This agreement becomes binding only when BOTH Party A and Party B confirm the identical canonical text SHA-256 digest.',
    confirmHashBtn: 'Confirm Identical Canonical Text & SHA-256',
    lockedBannerTitle: 'Dual SHA-256 Verified — Final Agreement Immutably Locked',
    turnsTitle: 'Room Ledger',
  },
  el: {
    tabLabel: 'Δύο Πλευρές, Μία Αίθουσα',
    title: 'Δύο Πλευρές, Μία Αίθουσα · Διμερής Διαπραγμάτευση Προσέγγισης',
    subtitle:
      'Τα ιδιωτικά όρια τιμής και χρόνου επιβάλλονται αποκλειστικά από κώδικα και δεν αποκαλύπτονται ποτέ στην άλλη πλευρά.',
    modeCreateBtn: 'Νέα Αίθουσα (Μέρος Α)',
    modeJoinBtn: 'Σύνδεσμος Πρόσκλησης (Μέρος Β)',
    createSectionTitle: 'Δημιουργία Αίθουσας & Συνδέσμου Μίας Χρήσης',
    partyANameLabel: 'Μέρος Α (Πλοιοκτήτης / Εταιρεία)',
    partyANamePlaceholder: 'Επωνυμία εταιρείας',
    vesselImoLabel: 'Αριθμός IMO Πλοίου (7 Ψηφία)',
    vesselImoPlaceholder: '7-ψήφιο IMO',
    vesselNameLabel: 'Όνομα Πλοίου',
    vesselNamePlaceholder: 'Όνομα πλοίου',
    portLabel: 'Λιμένας (UN/LOCODE)',
    portPlaceholder: 'π.χ. GRPIR',
    currencyLabel: 'Νόμισμα',
    ttlLabel: 'Διάρκεια Πρόσκλησης',
    ttlOneHour: '1 Ώρα (Μίας Χρήσης)',
    ttlOneDay: '24 Ώρες (Μίας Χρήσης)',
    ttlThreeDays: '72 Ώρες (Μίας Χρήσης)',
    privateLimitsTitle: 'Ιδιωτικά Όρια Διαπραγμάτευσης (Κρυφά από τον Αντισυμβαλλόμενο)',
    privateLimitsNote: 'Ελέγχονται αποκλειστικά από ντετερμινιστικό κώδικα στη δική σας πλευρά.',
    maxTotalLabel: 'Μέγιστο Συνολικό Ποσό',
    minTotalLabel: 'Ελάχιστο Συνολικό Ποσό',
    earliestEtaLabel: 'Νωρίτερο Αποδεκτό ETA (UTC)',
    latestEtaLabel: 'Αργότερο Αποδεκτό ETA (UTC)',
    maxDaysLabel: 'Μέγιστες Ημέρες Παραμονής',
    isoUtcPlaceholder: 'ΕΕΕΕ-ΜΜ-ΗΗΤΩΩ:ΛΛ:ΔΔZ (UTC)',
    createRoomBtn: 'Δημιουργία Αίθουσας',
    joinSectionTitle: 'Εξαργύρωση Συνδέσμου Μίας Χρήσης Χωρίς Λογαριασμό',
    inviteTokenLabel: 'Διακριτικό Πρόσκλησης',
    inviteTokenPlaceholder: 'neg_inv_...',
    partyBNameLabel: 'Μέρος Β (Ναυτικός Πράκτορας)',
    partyBNamePlaceholder: 'Επωνυμία πρακτορείου',
    claimInviteBtn: 'Είσοδος στην Αίθουσα',
    inviteCardTitle: 'Σύνδεσμος Πρόσκλησης Μίας Χρήσης με Λήξη',
    inviteManualNote: 'Το CAELUS δεν στέλνει αυτόματα εξωτερικά μηνύματα. Αντιγράψτε τον σύνδεσμο χειροκίνητα.',
    copyInviteBtn: 'Αντιγραφή Συνδέσμου',
    copiedInviteLabel: 'Αντιγράφηκε',
    expiresAtLabel: 'Λήξη',
    activeRoomTitle: 'Ενεργή Αίθουσα Διαπραγμάτευσης',
    refreshRoomBtn: 'Ανανέωση',
    closeLocalSessionBtn: 'Αλλαγή Αίθουσας',
    rolePartyALabel: 'Ρόλος: Μέρος Α',
    rolePartyBLabel: 'Ρόλος: Μέρος Β',
    statusOpen: 'ΑΝΟΙΧΤΗ',
    statusLocked: 'ΚΛΕΙΔΩΜΕΝΗ · ΔΙΠΛΗ ΕΠΙΒΕΒΑΙΩΣΗ SHA-256',
    statusExpired: 'ΕΛΗΞΕ',
    counterpartyWaiting: 'Αναμονή εισόδου αντισυμβαλλομένου.',
    counterpartyJoinedPrefix: 'Αντισυμβαλλόμενος:',
    saveLimitsBtn: 'Αποθήκευση Ιδιωτικών Ορίων',
    limitPassBadge: 'Η τρέχουσα προσφορά είναι εντός των ορίων σας.',
    limitBlockedBadge: 'Φραγή Κώδικα: Η προσφορά υπερβαίνει τα ιδιωτικά σας όρια.',
    offerFormTitle: 'Υποβολή Δομημένης Προσφοράς Proforma DA & ETA',
    offerEtaLabel: 'Προτεινόμενο ETA (ISO UTC)',
    offerDaysLabel: 'Ημέρες Παραμονής',
    offerLinesLabel: 'Γραμμές Proforma DA',
    addLineBtn: 'Προσθήκη Γραμμής',
    removeLineBtn: 'Αφαίρεση',
    lineDescPlaceholder: 'Περιγραφή',
    lineAmountPlaceholder: 'Ποσό',
    offerNotesLabel: 'Σημείωση Προσφοράς',
    offerNotesPlaceholder: 'Προαιρετική σημείωση',
    untrustedNoteFlaggedNotice: 'Εντοπίστηκε και εξουδετερώθηκε ύποπτο μοτίβο κειμένου.',
    submitOfferBtn: 'Υποβολή Προσφοράς',
    agreementSectionTitle: 'Κανονικό Τελικό Κείμενο Συμφωνίας & Κλείδωμα SHA-256',
    agreementNotReady: 'Δεν υπάρχει ακόμη προσφορά προς επιβεβαίωση.',
    sha256Label: 'Σύνοψη SHA-256',
    partyAConfirmed: 'Μέρος Α Επιβεβαίωσε SHA-256',
    partyAPending: 'Αναμονή Μέρους Α',
    partyBConfirmed: 'Μέρος Β Επιβεβαίωσε SHA-256',
    partyBPending: 'Αναμονή Μέρους Β',
    confirmDecisionNote: 'Δεσμευτική μόνο όταν ΚΑΙ τα δύο μέρη επιβεβαιώσουν το ίδιο SHA-256.',
    confirmHashBtn: 'Επιβεβαίωση Τελικού Κειμένου & SHA-256',
    lockedBannerTitle: 'Διπλή Επιβεβαίωση SHA-256 — Η Συμφωνία Κλειδώθηκε',
    turnsTitle: 'Ιστορικό Αίθουσας',
  },
  fr: {
    tabLabel: 'Deux Parties, Une Salle',
    title: 'Deux Parties, Une Salle · Négociation Bilatérale d’Escale',
    subtitle:
      'Vos limites privées de prix et d’horaire sont appliquées par le code uniquement ; elles ne sont jamais exposées à la contrepartie ni aux modèles.',
    modeCreateBtn: 'Créer une Salle (Partie A)',
    modeJoinBtn: 'Lien d’Invitation (Partie B)',
    createSectionTitle: 'Ouvrir une Salle & Générer un Lien Unique Temporaire',
    partyANameLabel: 'Partie A (Armateur / Opérateur)',
    partyANamePlaceholder: 'Raison sociale',
    vesselImoLabel: 'Numéro IMO du Navire (7 Chiffres)',
    vesselImoPlaceholder: 'IMO à 7 chiffres',
    vesselNameLabel: 'Nom du Navire',
    vesselNamePlaceholder: 'Nom du navire',
    portLabel: 'Port (UN/LOCODE)',
    portPlaceholder: 'ex. NLRTM',
    currencyLabel: 'Devise',
    ttlLabel: 'Durée du Lien Unique',
    ttlOneHour: '1 Heure (Usage Unique)',
    ttlOneDay: '24 Heures (Usage Unique)',
    ttlThreeDays: '72 Heures (Usage Unique)',
    privateLimitsTitle: 'Vos Limites Privées (Verrouillées par Code — Invisibles à la Contrepartie)',
    privateLimitsNote: 'Conservées séparément et vérifiées uniquement de votre côté.',
    maxTotalLabel: 'Montant Total Maximum (Plafond)',
    minTotalLabel: 'Montant Total Minimum (Plancher)',
    earliestEtaLabel: 'ETA Minimum Acceptable (UTC)',
    latestEtaLabel: 'ETA Maximum Acceptable (UTC)',
    maxDaysLabel: 'Jours Maximum à Quai',
    isoUtcPlaceholder: 'AAAA-MM-JJTHH:MM:SSZ (UTC)',
    createRoomBtn: 'Créer la Salle de Négociation',
    joinSectionTitle: 'Utiliser un Lien d’Invitation Unique Sans Compte',
    inviteTokenLabel: 'Jeton d’Invitation Unique',
    inviteTokenPlaceholder: 'neg_inv_...',
    partyBNameLabel: 'Partie B (Agent Maritime / Contrepartie)',
    partyBNamePlaceholder: 'Nom de l’agence',
    claimInviteBtn: 'Utiliser l’Invitation & Entrer',
    inviteCardTitle: 'Lien d’Invitation Unique avec Expiration',
    inviteManualNote:
      'CAELUS n’envoie jamais d’e-mail ou de message externe automatiquement. Copiez ce lien vous-même.',
    copyInviteBtn: 'Copier le Lien d’Invitation',
    copiedInviteLabel: 'Lien Copié',
    expiresAtLabel: 'Expire le',
    activeRoomTitle: 'Salle de Négociation Active',
    refreshRoomBtn: 'Actualiser la Salle',
    closeLocalSessionBtn: 'Changer de Salle',
    rolePartyALabel: 'Votre Rôle : Partie A',
    rolePartyBLabel: 'Votre Rôle : Partie B',
    statusOpen: 'OUVERTE · EN NÉGOCIATION',
    statusLocked: 'VERROUILLÉE · DOUBLE VALIDATION SHA-256',
    statusExpired: 'EXPIRÉE',
    counterpartyWaiting: 'La contrepartie n’a pas encore utilisé le lien unique.',
    counterpartyJoinedPrefix: 'Contrepartie Présente :',
    saveLimitsBtn: 'Mettre à Jour Mes Limites Privées',
    limitPassBadge: 'L’offre actuelle respecte vos limites privées.',
    limitBlockedBadge: 'Verrou Code : L’offre dépasse vos limites privées (validation bloquée).',
    offerFormTitle: 'Soumettre une Offre Structurée Proforma DA & ETA',
    offerEtaLabel: 'ETA Proposé (ISO UTC)',
    offerDaysLabel: 'Jours à Quai',
    offerLinesLabel: 'Lignes Proforma DA',
    addLineBtn: 'Ajouter une Ligne',
    removeLineBtn: 'Retirer',
    lineDescPlaceholder: 'Description',
    lineAmountPlaceholder: 'Montant',
    offerNotesLabel: 'Note d’Offre (Texte Brut Assaini)',
    offerNotesPlaceholder: 'Note opérationnelle facultative',
    untrustedNoteFlaggedNotice: 'Alerte sécurité : motif d’injection détecté et neutralisé.',
    submitOfferBtn: 'Soumettre l’Offre',
    agreementSectionTitle: 'Texte Canonique Final & Double Verrouillage SHA-256',
    agreementNotReady: 'Aucune offre soumise pour confirmation.',
    sha256Label: 'Empreinte SHA-256 du Texte Canonique',
    partyAConfirmed: 'Partie A a Confirmé SHA-256',
    partyAPending: 'En Attente de la Partie A',
    partyBConfirmed: 'Partie B a Confirmé SHA-256',
    partyBPending: 'En Attente de la Partie B',
    confirmDecisionNote:
      'L’accord ne devient contraignant que lorsque la Partie A ET la Partie B confirment exactement la même empreinte SHA-256.',
    confirmHashBtn: 'Confirmer le Texte Canonique & SHA-256',
    lockedBannerTitle: 'Double SHA-256 Vérifié — Accord Verrouillé Définitivement',
    turnsTitle: 'Journal de la Salle',
  },
};
