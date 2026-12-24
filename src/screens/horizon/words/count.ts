/** "3 days" in a language with more than two plural forms. */
export function counted(locale: string, forms: Partial<Record<Intl.LDMLPluralRule, string>> & { readonly other: string }): (n: number) => string {
  const rules = new Intl.PluralRules(locale);
  return (n) => `${n} ${forms[rules.select(n)] ?? forms.other}`;
}
