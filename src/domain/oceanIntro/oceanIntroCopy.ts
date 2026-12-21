/**
 * CAELUS Task 11 PR 5 (`ocean_intro`) — 4-Locale UI Copy (TR / EN / EL / FR)
 *
 * Strictly zero banned words and zero Turkish-only characters (`[ğĞşŞıİ]`) in `en`.
 */
import type { CaelusLocale } from '../../i18n';

export interface OceanIntroCopy {
  readonly introSkipLabel: string;
  readonly introSkipAria: string;
  readonly introRegionAria: string;
  readonly bosphorusTitle: string;
  readonly bosphorusSubtitle: string;
  readonly bosphorusAlt: string;
  readonly fleetStudioTitle: string;
  readonly fleetStudioSubtitle: string;
  readonly fleetStudioAlt: string;
  readonly delayedLoadingCaption: string;
  readonly shipBellToggleLabel: string;
  readonly shipBellToggleAria: string;
  readonly mapLifeTitle: string;
  readonly solarDay: string;
  readonly solarDusk: string;
  readonly solarNight: string;
  readonly windLabel: string;
  readonly waveLabel: string;
  readonly stormActiveLabel: string;
  readonly trails24hLabel: string;
  readonly trailFull24hLabel: string;
  readonly trailShortRecordLabel: string;
  readonly trailNoRecordLabel: string;
  readonly statusRingsLabel: string;
  readonly portApproachBtn: string;
  readonly portApproachExitBtn: string;
  readonly portApproachTitle: string;
  readonly berthLabel: string;
  readonly pilotStationLabel: string;
  readonly anchorageLabel: string;
  readonly docCountdownTitle: string;
  readonly remainingNmLabel: string;
  readonly etaHoursLabel: string;
  readonly dueInLabel: string;
  readonly dueNowLabel: string;
  readonly docFallbackPreArrival: string;
  readonly docFallbackIsps: string;
  readonly docFallbackCrewList: string;
  readonly docFallbackHealth: string;
  readonly studioOceanLabel: string;
}

export const OCEAN_INTRO_COPY: Readonly<Record<CaelusLocale, OceanIntroCopy>> = {
  tr: {
    introSkipLabel: 'Geç',
    introSkipAria: 'Derin okyanus açılış sahnesini geç',
    introRegionAria: 'CAELUS okyanus açılış sahnesi',
    bosphorusTitle: 'Boğaz Geçişi · Canlı Deniz Nöbeti',
    bosphorusSubtitle: 'Köprü hatları, akıntı ve canlı boğaz izleme kapağı',
    bosphorusAlt: 'Gece İstanbul Boğazı köprüleri',
    fleetStudioTitle: 'Filo Stüdyosu · 3B Gemi İkizi',
    fleetStudioSubtitle: 'Gerçek IMO verisiyle su geçirmez gövde ve canlı deniz durumu',
    fleetStudioAlt: 'Limanda feribot ve römorkör',
    delayedLoadingCaption: 'Deniz verisi hazırlanıyor...',
    shipBellToggleLabel: 'Kritik Çan',
    shipBellToggleAria: 'Yalnızca kritik uyarılar için kısa gemi çanı sesini aç veya kapat',
    mapLifeTitle: 'CANLI DENİZ DURUMU',
    solarDay: 'Gemi Yerel: Gündüz',
    solarDusk: 'Gemi Yerel: Alacakaranlık',
    solarNight: 'Gemi Yerel: Gece',
    windLabel: 'Rüzgar',
    waveLabel: 'Dalga',
    stormActiveLabel: 'Fırtına / Yağış',
    trails24hLabel: '24s İz',
    trailFull24hLabel: 'İz: son 24 saatlik kayıt',
    trailShortRecordLabel: 'İz: son {h} saatlik kayıt',
    trailNoRecordLabel: 'İz: kayıt yok',
    statusRingsLabel: 'Durum Halkası',
    portApproachBtn: 'Liman Yaklaşımı 3B',
    portApproachExitBtn: 'Yaklaşımdan Çık',
    portApproachTitle: '3B Liman Yaklaşımı',
    berthLabel: 'Rıhtım',
    pilotStationLabel: 'Kılavuz İstasyonu',
    anchorageLabel: 'Demir Sahası',
    docCountdownTitle: 'Varış Öncesi Evrak Sayacı',
    remainingNmLabel: 'Kalan',
    etaHoursLabel: 'Tahmini Varış',
    dueInLabel: 'Kalan süre',
    dueNowLabel: 'Şimdi bildir',
    docFallbackPreArrival: '24s Ön Varış Bildirimi',
    docFallbackIsps: 'ISPS Güvenlik Beyanı',
    docFallbackCrewList: 'Mürettebat / Yolcu Listesi (FAL 5/6)',
    docFallbackHealth: 'Deniz Sağlık Bildirimi (MDH)',
    studioOceanLabel: 'Derin Okyanus Stüdyosu',
  },
  en: {
    introSkipLabel: 'Skip',
    introSkipAria: 'Skip deep ocean opening scene',
    introRegionAria: 'CAELUS deep ocean opening scene',
    bosphorusTitle: 'Bosphorus Strait · Live Passage Watch',
    bosphorusSubtitle: 'Bridge corridors, sea traffic and live strait cover',
    bosphorusAlt: 'Night view of illuminated Bosphorus bridges',
    fleetStudioTitle: 'Fleet Studio · 3D Ship Twin',
    fleetStudioSubtitle: 'Watertight hull twin and live sea state from verified IMO records',
    fleetStudioAlt: 'Ferry and harbour tugboat at berth',
    delayedLoadingCaption: 'Preparing live maritime stage...',
    shipBellToggleLabel: 'Alert Bell',
    shipBellToggleAria: 'Toggle short ship-bell sound for critical alerts only',
    mapLifeTitle: 'LIVE SEA STAGE',
    solarDay: 'Ship Local: Day',
    solarDusk: 'Ship Local: Dusk',
    solarNight: 'Ship Local: Night',
    windLabel: 'Wind',
    waveLabel: 'Wave',
    stormActiveLabel: 'Storm / Rain',
    trails24hLabel: '24h Trails',
    trailFull24hLabel: 'Trail: last 24h record',
    trailShortRecordLabel: 'Trail: last {h}h record',
    trailNoRecordLabel: 'Trail: no record',
    statusRingsLabel: 'Status Ring',
    portApproachBtn: '3D Port Approach',
    portApproachExitBtn: 'Exit Approach',
    portApproachTitle: '3D Port Approach',
    berthLabel: 'Berth',
    pilotStationLabel: 'Pilot Station',
    anchorageLabel: 'Anchorage',
    docCountdownTitle: 'Pre-Arrival Document Countdown',
    remainingNmLabel: 'Remaining',
    etaHoursLabel: 'ETA',
    dueInLabel: 'Due in',
    dueNowLabel: 'Submit now',
    docFallbackPreArrival: '24h Pre-Arrival Notice',
    docFallbackIsps: 'ISPS Security Declaration',
    docFallbackCrewList: 'Crew / Passenger List (FAL 5/6)',
    docFallbackHealth: 'Maritime Declaration of Health',
    studioOceanLabel: 'Deep Ocean Studio',
  },
  el: {
    introSkipLabel: 'Παράλειψη',
    introSkipAria: 'Παράλειψη σκηνής εισαγωγής ωκεανού',
    introRegionAria: 'Σκηνή εισαγωγής ωκεανού CAELUS',
    bosphorusTitle: 'Στενά Βοσπόρου · Ζωντανή Επιτήρηση',
    bosphorusSubtitle: 'Διάδρομοι γεφυρών, θαλάσσια κυκλοφορία και ζωντανό εξώφυλλο',
    bosphorusAlt: 'Νυχτερινή άποψη φωτισμένων γεφυρών Βοσπόρου',
    fleetStudioTitle: 'Στούντιο Στόλου · 3D Ψηφιακό Δίδυμο',
    fleetStudioSubtitle: 'Υδατοστεγές κύτος και ζωντανή κατάσταση θάλασσας από δεδομένα IMO',
    fleetStudioAlt: 'Πορθμείο και ρυμουλκό στο λιμάνι',
    delayedLoadingCaption: 'Προετοιμασία θαλάσσιας σκηνής...',
    shipBellToggleLabel: 'Καμπάνα',
    shipBellToggleAria: 'Ενεργοποίηση ή απενεργοποίηση σύντομης καμπάνας πλοίου μόνο για κρίσιμες ειδοποιήσεις',
    mapLifeTitle: 'ΖΩΝΤΑΝΗ ΘΑΛΑΣΣΑ',
    solarDay: 'Τοπική Πλοίου: Ημέρα',
    solarDusk: 'Τοπική Πλοίου: Λυκόφως',
    solarNight: 'Τοπική Πλοίου: Νύχτα',
    windLabel: 'Άνεμος',
    waveLabel: 'Κύμα',
    stormActiveLabel: 'Καταιγίδα / Βροχή',
    trails24hLabel: 'Ίχνη 24ω',
    trailFull24hLabel: 'Ίχνος: καταγραφή 24 ωρών',
    trailShortRecordLabel: 'Ίχνος: καταγραφή {h} ωρών',
    trailNoRecordLabel: 'Ίχνος: χωρίς καταγραφή',
    statusRingsLabel: 'Δακτύλιος Κατάστασης',
    portApproachBtn: 'Προσέγγιση Λιμένα 3D',
    portApproachExitBtn: 'Έξοδος Προσέγγισης',
    portApproachTitle: 'Προσέγγιση Λιμένα 3D',
    berthLabel: 'Προβλήτα',
    pilotStationLabel: 'Σταθμός Πλοηγού',
    anchorageLabel: 'Αγκυροβόλιο',
    docCountdownTitle: 'Αντίστροφη Μέτρηση Εγγράφων Άφιξης',
    remainingNmLabel: 'Υπόλοιπο',
    etaHoursLabel: 'Εκτιμ. Άφιξη',
    dueInLabel: 'Προθεσμία σε',
    dueNowLabel: 'Υποβολή τώρα',
    docFallbackPreArrival: 'Ειδοποίηση 24ω Πριν την Άφιξη',
    docFallbackIsps: 'Δήλωση Ασφαλείας ISPS',
    docFallbackCrewList: 'Κατάσταση Πληρώματος / Επιβατών',
    docFallbackHealth: 'Ναυτιλιακή Δήλωση Υγείας',
    studioOceanLabel: 'Στούντιο Βαθέος Ωκεανού',
  },
  fr: {
    introSkipLabel: 'Passer',
    introSkipAria: 'Passer la scène d’ouverture océanique',
    introRegionAria: 'Scène d’ouverture océanique CAELUS',
    bosphorusTitle: 'Détroit du Bosphore · Veille en Direct',
    bosphorusSubtitle: 'Ponts, trafic maritime et couverture animée des détroits',
    bosphorusAlt: 'Vue nocturne des ponts illuminés du Bosphore',
    fleetStudioTitle: 'Studio Flotte · Jumeau 3D du Navire',
    fleetStudioSubtitle: 'Coque étanche et état de mer réel issus des registres IMO',
    fleetStudioAlt: 'Ferry et remorqueur portuaire à quai',
    delayedLoadingCaption: 'Préparation de la scène maritime...',
    shipBellToggleLabel: 'Cloche',
    shipBellToggleAria: 'Activer ou désactiver la courte cloche de bord pour les alertes critiques uniquement',
    mapLifeTitle: 'MER EN DIRECT',
    solarDay: 'Heure Locale Navire : Jour',
    solarDusk: 'Heure Locale Navire : Crépuscule',
    solarNight: 'Heure Locale Navire : Nuit',
    windLabel: 'Vent',
    waveLabel: 'Vague',
    stormActiveLabel: 'Orage / Pluie',
    trails24hLabel: 'Traces 24h',
    trailFull24hLabel: 'Trace : relevé 24 h',
    trailShortRecordLabel: 'Trace : relevé {h} h',
    trailNoRecordLabel: 'Trace : aucun relevé',
    statusRingsLabel: 'Anneau d’État',
    portApproachBtn: 'Approche Portuaire 3D',
    portApproachExitBtn: 'Quitter l’Approche',
    portApproachTitle: 'Approche Portuaire 3D',
    berthLabel: 'Quai',
    pilotStationLabel: 'Station de Pilotage',
    anchorageLabel: 'Mouillage',
    docCountdownTitle: 'Compte à Rebours Documents d’Arrivée',
    remainingNmLabel: 'Restant',
    etaHoursLabel: 'ETA',
    dueInLabel: 'Échéance dans',
    dueNowLabel: 'Transmettre maintenant',
    docFallbackPreArrival: 'Préavis d’Arrivée 24h',
    docFallbackIsps: 'Déclaration de Sûreté ISPS',
    docFallbackCrewList: 'Liste Équipage / Passagers (FAL 5/6)',
    docFallbackHealth: 'Déclaration Maritime de Santé',
    studioOceanLabel: 'Studio Océan Profond',
  },
};
