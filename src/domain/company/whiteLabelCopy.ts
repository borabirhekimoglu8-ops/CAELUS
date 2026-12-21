import type { CaelusLocale } from '../../i18n';

export interface WhiteLabelCopy {
  readonly badgeAriaPrefix: string;
  readonly logoAltSuffix: string;
}

export const WHITE_LABEL_COPY: Record<CaelusLocale, WhiteLabelCopy> = {
  tr: {
    badgeAriaPrefix: 'Aktif şirket markası',
    logoAltSuffix: 'şirket logosu',
  },
  en: {
    badgeAriaPrefix: 'Active company brand',
    logoAltSuffix: 'company logo',
  },
  el: {
    badgeAriaPrefix: 'Ενεργή εταιρική ταυτότητα',
    logoAltSuffix: 'λογότυπο εταιρείας',
  },
  fr: {
    badgeAriaPrefix: 'Marque de la compagnie active',
    logoAltSuffix: 'logo de la compagnie',
  },
};
