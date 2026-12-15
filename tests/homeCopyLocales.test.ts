import { describe, expect, it } from 'vitest';
import { homeEntryLabels, homeLiveCopy } from '../src/components/home/homeLive';
import { dayPlanCopy } from '../src/components/home/DayPlan';
import { voyagesCopy } from '../src/components/home/Voyages';

// Ana ekranda Yunanca ve Fransızca seçildiğinde İngilizce metin kalmamalı.
describe('ana ekran metinleri dört dilde', () => {
  const others = ['tr', 'el', 'fr'] as const;

  it('rota yardım satırı ve son kullanılan limanlar dile göre değişir', () => {
    const en = homeLiveCopy('en');
    for (const loc of others) {
      const c = homeLiveCopy(loc);
      expect(c.routeNeedPorts).not.toBe(en.routeNeedPorts);
      expect(c.recentPorts).not.toBe(en.recentPorts);
      expect(c.routeShare).not.toBe(en.routeShare);
    }
    expect(homeLiveCopy('de').routeNeedPorts).toBe(en.routeNeedPorts);
  });

  it('başlık altındaki üç bağlantının adı dile göre değişir', () => {
    const en = homeEntryLabels('en');
    for (const loc of others) {
      const c = homeEntryLabels(loc);
      expect(c.howItWorks).not.toBe(en.howItWorks);
      expect(c.dataStatus).not.toBe(en.dataStatus);
      expect(c.fieldMode).not.toBe(en.fieldMode);
    }
  });

  it('Bugün bandı ve sefer metinleri dile göre değişir', () => {
    const en = dayPlanCopy('en');
    const enV = voyagesCopy('en');
    for (const loc of others) {
      expect(dayPlanCopy(loc).title).not.toBe(en.title);
      expect(dayPlanCopy(loc).noVoyages).not.toBe(en.noVoyages);
      expect(voyagesCopy(loc).save).not.toBe(enV.save);
      expect(voyagesCopy(loc).status.monitor).not.toBe(enV.status.monitor);
    }
  });

  it('Bugün bandı kayıt düğmesinin adını doğru anar', () => {
    for (const loc of ['tr', 'en', 'el', 'fr'] as const) {
      const save = voyagesCopy(loc).save.toLowerCase();
      expect(dayPlanCopy(loc).noVoyages.toLowerCase()).toContain(save);
    }
  });
});
