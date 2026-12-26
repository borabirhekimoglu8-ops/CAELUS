/** The answers of the safety, scenario and rival screens, for the sky of their pages. */
import type { CaelusLocale } from '../i18n';

type Say<A extends string[]> = (...words: A) => string;

interface RouteFindings {
  readonly keel: {
    readonly ask: string;
    readonly under: Say<[metres: string]>;
    readonly over: string;
    readonly need: Say<[metres: string]>;
    readonly ownDepth: Say<[ports: string]>;
    readonly draught: Say<[metres: string]>;
    readonly sinks: Say<[metres: string]>;
    readonly bed: Say<[metres: string]>;
    readonly picture: string;
    readonly rule: string;
    readonly found: string;
    readonly limit: string;
    readonly source: string;
  };
  readonly scenarios: Record<'nominal' | 'meltem_surge' | 'bunker_spike' | 'border_queue', string>;
  readonly who: string;
  readonly change: string;
  readonly day: { readonly brings: Say<[euros: string]>; readonly loses: Say<[euros: string]>; readonly stays: string; readonly even: Say<[load: string]>; readonly fixed: Say<[euros: string]>; readonly never: string };
  readonly split: { readonly better: Say<[scenario: string]>; readonly same: string; readonly by: Say<[euros: string]> };
  readonly slot: { readonly best: Say<[hours: string]>; readonly free: string; readonly taken: string; readonly model: string };
  readonly rivals: { readonly count: Say<[n: string]>; readonly none: string; readonly cheapest: Say<[name: string, fare: string]>; readonly noneLead: string; readonly agents: string; readonly rival: string };
}

export const ROUTE_FINDINGS: Record<CaelusLocale, RouteFindings> = {
  tr: {
    keel: {
      ask: 'Omurganın altında ne kadar su var?',
      under: (m) => `Omurganın altında ${m} m su kalıyor`,
      over: 'Bu haliyle emniyet sınırı aşılıyor',
      ownDepth: (p) => `${p} için derinlik sizin yazdığınız değerdir, resmî kayıt değildir.`,
      need: (m) => `En az ${m} m gerekir. Liman kaydındaki derinlikle bir ön hesaptır, seyir haritasının yerini tutmaz.`,
      draught: (m) => `Su çekimi ${m} m`,
      sinks: (m) => `Hızla çökme ve dalga payı ${m} m`,
      bed: (m) => `Deniz dibi ${m} m`,
      picture: 'Su çekimi, çökme ve deniz dibi',
      rule: 'Kural', found: 'Bulunan', limit: 'Sınır',
      source: 'CAELUS emniyet ve sefer hesabı',
    },
    scenarios: { nominal: 'Sıradan gün', meltem_surge: 'Sert meltem', bunker_spike: 'Yakıt %15 pahalı', border_queue: 'Gümrük kuyruğu' },
    who: 'Kim etkilenir', change: 'Ne değişir',
    day: {
      brings: (e) => `Hat günde ${e} bırakıyor`,
      loses: (e) => `Hat günde ${e} kaybettiriyor`,
      stays: 'Bu denizde sefer yok',
      even: (l) => `Kâra geçmek için gemi ${l} dolmalı.`,
      fixed: (e) => `Gemi bağlı dururken günde ${e} gider sürer.`,
      never: 'Bu fiyat ve giderlerle tam dolu gemi bile kâra geçmiyor.',
    },
    split: { better: (s) => `Daha iyisi: ${s}`, same: 'İki senaryo aynı sonucu veriyor', by: (e) => `Günde ${e} fark ediyor.` },
    slot: { best: (h) => `En iyi kalkış ${h}`, free: 'Talep yüksek ve modele göre o saatte rakip yok.', taken: 'Talep yüksek, ama modele göre o saatte rakip de kalkıyor.', model: 'Rakip kaydı olmadığı için yalnızca talep modeline göre.' },
    rivals: { count: (n) => `Bu hatta ${n} rakip`, none: 'Bu hatta kayıtlı rakip yok', cheapest: (n, f) => `En ucuz tek yön ${n}, ${f}.`, noneLead: 'Rakip fiyatları sizin kaydınızdan gelir, uydurma tarife gösterilmez.', agents: 'Liman acentelerini aç', rival: 'Rakip' },
  },
  en: {
    keel: {
      ask: 'How much water is under the keel?',
      under: (m) => `${m} m of water under the keel`,
      over: 'As it stands, a safety limit is passed',
      ownDepth: (p) => `The depth of ${p} is the figure you wrote, not an official record.`,
      need: (m) => `At least ${m} m is needed. A first check with the depth on the port’s record; it does not replace a chart.`,
      draught: (m) => `Draught ${m} m`,
      sinks: (m) => `Squat and wave margin ${m} m`,
      bed: (m) => `Seabed ${m} m`,
      picture: 'Draught, squat and seabed',
      rule: 'Rule', found: 'Found', limit: 'Limit',
      source: 'CAELUS safety and voyage calculation',
    },
    scenarios: { nominal: 'Ordinary day', meltem_surge: 'Strong meltemi', bunker_spike: 'Fuel 15% dearer', border_queue: 'Customs queue' },
    who: 'Who feels it', change: 'What changes',
    day: {
      brings: (e) => `The line leaves ${e} a day`,
      loses: (e) => `The line loses ${e} a day`,
      stays: 'No sailing in this sea',
      even: (l) => `The ship has to be ${l} full to make a profit.`,
      fixed: (e) => `Tied up, the ship still costs ${e} a day.`,
      never: 'At these prices even a full ship makes no profit.',
    },
    split: { better: (s) => `The better one: ${s}`, same: 'Both scenarios give the same result', by: (e) => `It makes ${e} of difference a day.` },
    slot: { best: (h) => `Best departure ${h}`, free: 'Demand is high and the model sees no rival at that hour.', taken: 'Demand is high, but the model sees a rival leaving at that hour too.', model: 'From the demand model alone, as no rival is on record.' },
    rivals: { count: (n) => `${n} rivals on this line`, none: 'No rival on record for this line', cheapest: (n, f) => `The cheapest one-way fare is ${n}, ${f}.`, noneLead: 'Rival fares come from your own records; no made-up tariff is shown.', agents: 'Open the port agents', rival: 'Rival' },
  },
  el: {
    keel: {
      ask: 'Πόσο νερό υπάρχει κάτω από την καρένα;',
      under: (m) => `Μένουν ${m} μ. νερού κάτω από την καρένα`,
      over: 'Έτσι όπως είναι, ξεπερνιέται όριο ασφαλείας',
      ownDepth: (p) => `Το βάθος για ${p} είναι η τιμή που γράψατε, όχι επίσημο στοιχείο.`,
      need: (m) => `Χρειάζονται τουλάχιστον ${m} μ. Πρώτος έλεγχος με το βάθος του λιμανιού, δεν αντικαθιστά τον ναυτικό χάρτη.`,
      draught: (m) => `Βύθισμα ${m} μ.`,
      sinks: (m) => `Καθίζηση και περιθώριο κύματος ${m} μ.`,
      bed: (m) => `Βυθός ${m} μ.`,
      picture: 'Βύθισμα, καθίζηση και βυθός',
      rule: 'Κανόνας', found: 'Μέτρηση', limit: 'Όριο',
      source: 'Υπολογισμός ασφάλειας και ταξιδιού CAELUS',
    },
    scenarios: { nominal: 'Συνηθισμένη μέρα', meltem_surge: 'Ισχυρό μελτέμι', bunker_spike: 'Καύσιμα 15% ακριβότερα', border_queue: 'Ουρά στο τελωνείο' },
    who: 'Ποιον επηρεάζει', change: 'Τι αλλάζει',
    day: {
      brings: (e) => `Η γραμμή αφήνει ${e} την ημέρα`,
      loses: (e) => `Η γραμμή χάνει ${e} την ημέρα`,
      stays: 'Δεν γίνεται πλους με αυτή τη θάλασσα',
      even: (l) => `Για κέρδος το πλοίο πρέπει να είναι γεμάτο κατά ${l}.`,
      fixed: (e) => `Δεμένο το πλοίο κοστίζει ακόμη ${e} την ημέρα.`,
      never: 'Με αυτές τις τιμές ούτε γεμάτο πλοίο βγάζει κέρδος.',
    },
    split: { better: (s) => `Το καλύτερο: ${s}`, same: 'Τα δύο σενάρια δίνουν το ίδιο αποτέλεσμα', by: (e) => `Η διαφορά είναι ${e} την ημέρα.` },
    slot: { best: (h) => `Καλύτερη αναχώρηση ${h}`, free: 'Η ζήτηση είναι υψηλή και το μοντέλο δεν βλέπει ανταγωνιστή εκείνη την ώρα.', taken: 'Η ζήτηση είναι υψηλή, αλλά φεύγει και ανταγωνιστής.', model: 'Μόνο από το μοντέλο ζήτησης, δεν υπάρχει καταγεγραμμένος ανταγωνιστής.' },
    rivals: { count: (n) => `${n} ανταγωνιστές σε αυτή τη γραμμή`, none: 'Κανένας καταγεγραμμένος ανταγωνιστής', cheapest: (n, f) => `Το φθηνότερο απλό εισιτήριο: ${n}, ${f}.`, noneLead: 'Οι τιμές των ανταγωνιστών έρχονται από τα δικά σας αρχεία, δεν εμφανίζεται επινοημένο τιμολόγιο.', agents: 'Άνοιγμα πρακτόρων λιμένα', rival: 'Ανταγωνιστής' },
  },
  fr: {
    keel: {
      ask: 'Combien d’eau sous la quille ?',
      under: (m) => `Il reste ${m} m d’eau sous la quille`,
      over: 'En l’état, une limite de sécurité est dépassée',
      ownDepth: (p) => `La profondeur de ${p} est la valeur que vous avez saisie, pas une donnée officielle.`,
      need: (m) => `Il faut au moins ${m} m. Premier contrôle avec la profondeur du port, il ne remplace pas la carte marine.`,
      draught: (m) => `Tirant d’eau ${m} m`,
      sinks: (m) => `Enfoncement et marge de houle ${m} m`,
      bed: (m) => `Fond à ${m} m`,
      picture: 'Tirant d’eau, enfoncement et fond',
      rule: 'Règle', found: 'Constaté', limit: 'Limite',
      source: 'Calcul de sécurité et de voyage CAELUS',
    },
    scenarios: { nominal: 'Jour ordinaire', meltem_surge: 'Fort meltem', bunker_spike: 'Carburant 15 % plus cher', border_queue: 'File à la douane' },
    who: 'Qui le ressent', change: 'Ce qui change',
    day: {
      brings: (e) => `La ligne laisse ${e} par jour`,
      loses: (e) => `La ligne perd ${e} par jour`,
      stays: 'Pas de traversée par cette mer',
      even: (l) => `Le navire doit être rempli à ${l} pour gagner de l’argent.`,
      fixed: (e) => `À quai, le navire coûte encore ${e} par jour.`,
      never: 'À ces prix, même un navire plein ne gagne rien.',
    },
    split: { better: (s) => `Le meilleur : ${s}`, same: 'Les deux scénarios donnent le même résultat', by: (e) => `La différence est de ${e} par jour.` },
    slot: { best: (h) => `Meilleur départ ${h}`, free: 'La demande est forte et le modèle ne voit aucun concurrent à cette heure.', taken: 'La demande est forte, mais un concurrent part aussi à cette heure.', model: 'D’après le seul modèle de demande, aucun concurrent n’est enregistré.' },
    rivals: { count: (n) => `${n} concurrents sur cette ligne`, none: 'Aucun concurrent enregistré sur cette ligne', cheapest: (n, f) => `L’aller simple le moins cher : ${n}, ${f}.`, noneLead: 'Les prix des concurrents viennent de vos dossiers, aucun tarif inventé n’est montré.', agents: 'Ouvrir les agents du port', rival: 'Concurrent' },
  },
};
