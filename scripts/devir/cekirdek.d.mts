export type Kim = 'claude' | 'gemini';
export interface Not { yapildi: string; kalan: string; kabul: string[]; dosyalar: string[]; uyari: string }
export interface Is {
  id: string; baslik: string; defter: string | null;
  durum: 'sirada' | 'calisiliyor' | 'devir' | 'pr' | 'engelli' | 'bitti';
  sahip: { kim: Kim; oturum: string; yer: string; alindi: string; nabiz: string } | null;
  dal: string | null; geminiOlur: boolean; not: Not; pr: number | null; deneme: number; neden: string | null;
  gecmis: { zaman: string; kim: string; olay: string }[];
}
export interface Durum { surum: number; limit: { doldu: true; sifirlanma: string | null } | null; isler: Is[] }
export interface LimitKaydi { goruldu: number; pencereler: { ad: string; yuzde: number; sifirlanma: number | null }[] }
export interface LimitDurumu { seviye: 'bilinmiyor' | 'iyi' | 'yakin' | 'son'; ad?: string; yuzde?: number; sifirlanma?: number | null }
type Kimlik = { id: string; kim: Kim; oturum: string };
type NotGirdisi = Partial<{ yapildi: string; kalan: string; kabul: string | string[]; dosyalar: string | string[]; uyari: string }>;

export const SURE_DK: Record<Kim, number>;
export const EN_COK_DENEME: number;
export const GEMINI_AYARLARI: {
  agentMode: string; allowNonWorkspaceAccess: boolean; useG1Credits: boolean;
  permissions: { allow: string[]; ask: string[]; deny: string[] };
};
export class DevirHatasi extends Error { kod: number }
export function bosDurum(): Durum;
export function gizliBul(metin: string): string[];
export function ekle(d: Durum, g: { id: string; baslik: string; defter?: string; dal?: string; geminiOlur?: boolean; not?: NotGirdisi }, simdi: number): Is;
export function al(d: Durum, g: Kimlik & { yer?: string; zorla?: boolean; sonCommitMs?: number }, simdi: number): Is & { sahip: NonNullable<Is['sahip']> };
export function nabiz(d: Durum, g: Kimlik & { dal?: string; not?: NotGirdisi }, simdi: number): Is;
export function birak(d: Durum, g: Kimlik & { sonuc?: string; neden?: string; pr?: number | string; dal?: string; not?: NotGirdisi }, simdi: number): Is;
export function limitOku(girdi: unknown, simdi: number): LimitKaydi | null;
export function limitDurumu(kayit: LimitKaydi | null, simdi: number, esik: number): LimitDurumu;
export function planLimitiMi(girdi: unknown, limit: LimitDurumu): boolean;
export function limitYaz(d: Durum, g: { doldu: boolean; sifirlanma?: number }): Durum['limit'];
export function geminiIcinSec(d: Durum, simdi: number, sonCommitler?: Record<string, number>): Is | null;
export function sinirIhlalleri(degisenler: { yol: string; tur: string; baglanti?: boolean }[]): string[];
export function istemYaz(is: Is): string;
