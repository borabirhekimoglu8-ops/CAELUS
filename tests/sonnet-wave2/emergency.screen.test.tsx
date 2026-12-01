import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { WithCaelus } from '../helpers/caelusTestContext';
import { EmergencySopepSarCards } from '../../src/ui/operations/EmergencySopepSarCards';
import { findForbiddenJargon } from '../../src/utils/jargonGuard';

const mount = () =>
  render(
    <WithCaelus>
      <EmergencySopepSarCards />
    </WithCaelus>
  );

describe('Acil Eylem Kartları ekranı', () => {
  it('render: kök, başlık, uyarı, jargon yok, rozet ve kanıt', () => {
    const { container } = mount();
    expect(screen.getByTestId('screen-cards')).toBeTruthy();
    expect(screen.getByText('Acil Eylem Kartları (SOPEP / SAR)')).toBeTruthy();
    expect(screen.getByText(/Hukuki\/yönetsel tavsiye değildir/)).toBeTruthy();
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
    expect(screen.getAllByTestId('freshness-badge').length).toBe(6);
    expect(container.textContent).toContain('Hesap');
    fireEvent.click(screen.getAllByRole('button', { name: 'Hesabı göster' })[0]);
    expect(screen.getByText('İlerleme = tamamlanan ÷ toplam adım')).toBeTruthy();
    expect(screen.getByText(/0\/5 adım \(%0\)/)).toBeTruthy();
    // telefon / e-posta yok; yerel numara alanı düzenlenebilir
    expect(container.textContent).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    const input = screen.getAllByPlaceholderText('Şirket acil durum planındaki numarayı girin')[0] as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'deneme' } });
    expect(input.value).toBe('deneme');
  });

  it('adım işaretleme ilerleme çubuğunu ve sayacı günceller', () => {
    mount();
    const card = screen.getByTestId('card-sopep');
    expect(within(card).getByTestId('card-count-sopep').textContent).toBe('0/5');
    fireEvent.click(screen.getByTestId('step-sopep-s1'));
    fireEvent.click(screen.getByTestId('step-sopep-s2'));
    fireEvent.click(screen.getByTestId('step-sopep-s3'));
    expect(within(card).getByTestId('card-count-sopep').textContent).toBe('3/5');
    expect(within(card).getByTestId('card-pct-sopep').textContent).toContain('%60');
    expect(within(card).getByRole('img', { name: /%60 tamamlandı/ })).toBeTruthy();
    fireEvent.click(screen.getByTestId('step-sopep-s3'));
    expect(within(card).getByTestId('card-count-sopep').textContent).toBe('2/5');
  });

  it('arama kartları süzer (aksan ve büyük/küçük harf duyarsız)', () => {
    mount();
    const search = screen.getByTestId('emergency-search');
    fireEvent.change(search, { target: { value: 'YANGIN' } });
    expect(screen.getByTestId('card-yangin')).toBeTruthy();
    expect(screen.queryByTestId('card-sopep')).toBeNull();
    expect(screen.getByTestId('emergency-count').textContent).toContain('1 / 6');
    fireEvent.change(search, { target: { value: 'zzzz' } });
    expect(screen.getByText(/eşleşen kart yok/)).toBeTruthy();
    fireEvent.change(search, { target: { value: '' } });
    expect(screen.getByTestId('emergency-count').textContent).toContain('6 / 6');
  });

  it('klavye 1–5 tuşları odaktaki kartın adımını işaretler', () => {
    mount();
    const card = screen.getByTestId('card-sopep');
    card.focus();
    fireEvent.keyDown(card, { key: '1' });
    fireEvent.keyDown(card, { key: '5' });
    expect((screen.getByTestId('step-sopep-s1') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByTestId('step-sopep-s5') as HTMLInputElement).checked).toBe(true);
    expect(within(card).getByTestId('card-count-sopep').textContent).toBe('2/5');
    fireEvent.keyDown(card, { key: '1' });
    expect(within(card).getByTestId('card-count-sopep').textContent).toBe('1/5');
    // metin kutusunda yazarken işaretlenmez
    const area = card.querySelector('textarea')!;
    fireEvent.keyDown(area, { key: '2' });
    expect(within(card).getByTestId('card-count-sopep').textContent).toBe('1/5');
    expect(screen.getByText(/1–5 tuşları/)).toBeTruthy();
  });

  it('"Karta git" kartı açar ve odaklar', () => {
    mount();
    expect(screen.queryByTestId('card-body-lof')).toBeNull();
    fireEvent.click(screen.getByTestId('goto-lof'));
    expect(screen.getByTestId('card-body-lof')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByTestId('card-lof'));
    const body = within(screen.getByTestId('card-body-lof'));
    expect(body.getByText(/No Cure – No Pay/)).toBeTruthy();
    expect(body.getByText(/acente sıfatıyla/)).toBeTruthy();
  });

  it('sabit genişlik > 360px kullanmaz', () => {
    const { container } = mount();
    const html = container.innerHTML;
    const widths = [...html.matchAll(/(?:min-)?width:\s*(\d+)px/g)].map((m) => Number(m[1]));
    expect(widths.every((w) => w <= 360)).toBe(true);
  });
});
