/** Speed, seats and fuel of the ship, written by the person who knows it; without them no voyage has a cost. */
import { useState, type FormEvent } from 'react';
import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import type { ShipFigures } from '../../domain/fleet/ownShipFigures';
import { useI18n } from '../../i18n';
import { PageField } from './HorizonPage';
import { PAGE_COPY } from './pageCopy';

const written = (n: number) => (n > 0 ? String(n) : '');

export function ShipFiguresForm({ ship, onSave }: { readonly ship: VerifiedImoVessel; readonly onSave: (figures: ShipFigures) => void }) {
  const { locale } = useI18n();
  const copy = (PAGE_COPY[locale] ?? PAGE_COPY.en).figures;
  const [speed, setSpeed] = useState(written(ship.serviceSpeedKnots));
  const [seats, setSeats] = useState(written(ship.paxCapacity));
  const [fuel, setFuel] = useState(written(ship.fuelBurnKgPerHourAtService));
  const figures = { speedKnots: Number(speed), seats: Math.round(Number(seats)), fuelKgPerHour: Number(fuel) };
  const whole = Object.values(figures).every((n) => Number.isFinite(n) && n > 0);
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (whole) onSave(figures);
  };
  const field = (name: string, value: string, set: (v: string) => void, testId: string, step: string) => (
    <PageField name={name}>
      <input type="number" inputMode="decimal" min={0} step={step} data-testid={testId} value={value} onChange={(e) => set(e.target.value)} />
    </PageField>
  );
  return (
    <form className="hp-form" data-testid="ship-figures" onSubmit={save}>
      {field(copy.speed, speed, setSpeed, 'ship-figures-speed', '0.1')}
      {field(copy.seats, seats, setSeats, 'ship-figures-seats', '1')}
      {field(copy.fuel, fuel, setFuel, 'ship-figures-fuel', '1')}
      <button type="submit" className="hp-act" data-testid="ship-figures-save" disabled={!whole}>{copy.save}</button>
      <p>{copy.kept}</p>
    </form>
  );
}
