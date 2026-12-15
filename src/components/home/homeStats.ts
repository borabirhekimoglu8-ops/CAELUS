/** Ana sayfa alan satırlarının altındaki canlı sayaç metinleri (yalnız gerçek kaynaktan gelen sayılar). */
export interface HomeStatCopy {
  straits: (transit: number, queue: number) => string;
  market: (total: number) => string;
  route: (nm: number) => string;
}

const tr: HomeStatCopy = {
  straits: (t, q) => `${t} geçişte · ${q} demirde`,
  market: (n) => `${n} güncel kayıt`,
  route: (nm) => `${nm.toLocaleString('tr-TR')} NM`,
};

const en: HomeStatCopy = {
  straits: (t, q) => `${t} in transit · ${q} at anchor`,
  market: (n) => `${n} current items`,
  route: (nm) => `${nm.toLocaleString('en-GB')} NM`,
};

const el: HomeStatCopy = {
  straits: (t, q) => `${t} σε διέλευση · ${q} σε αγκυροβόληση`,
  market: (n) => `${n} τρέχουσες καταχωρίσεις`,
  route: (nm) => `${nm.toLocaleString('el-GR')} NM`,
};

const fr: HomeStatCopy = {
  straits: (t, q) => `${t} en transit · ${q} à l'ancre`,
  market: (n) => `${n} éléments récents`,
  route: (nm) => `${nm.toLocaleString('fr-FR')} NM`,
};

export function homeStatCopy(locale: string): HomeStatCopy {
  if (locale === 'tr') return tr;
  if (locale === 'el') return el;
  if (locale === 'fr') return fr;
  return en;
}
