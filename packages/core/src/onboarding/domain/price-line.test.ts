import { describe, expect, it } from 'vitest';
import { amountsIn, isQuotation, namesCurrency, readPriceLine, tidyLine } from './price-line.ts';

const read = (line: string, amountMinor: number) => readPriceLine(tidyLine(line), amountMinor);

describe('a line that states a price', () => {
  it('gives the price the name the line gives it, whole', () => {
    expect(read('- Familienshooting: 290 €', 29000)).toEqual({
      name: 'Familienshooting',
      from: false,
      note: '',
      money: '€',
    });
    // A price for teams stays a price for teams.
    expect(read('Business-Porträt für Teams ab 1.890 Euro', 189000)).toEqual({
      name: 'Business-Porträt für Teams',
      from: true,
      note: '',
      money: 'Euro',
    });
    expect(read('Familienshooting Mini (20 Minuten): 90 €', 9000)?.name).toBe(
      'Familienshooting Mini (20 Minuten)',
    );
    expect(read('### Newborn session – £350', 35000)?.name).toBe('Newborn session');
    expect(read('Ein Shooting kostet 290 €', 29000)?.name).toBe('Ein Shooting');
    expect(read('Gutschein für 50 €', 5000)?.name).toBe('Gutschein');
  });

  it('reads "from" from the line’s own words, and from nothing else', () => {
    expect(read('- Neugeborenen-Shooting ab 340,00 €', 34000)).toMatchObject({
      name: 'Neugeborenen-Shooting',
      from: true,
    });
    expect(read('Headshots from £120', 12000)).toMatchObject({ name: 'Headshots', from: true });
    expect(read('Weddings starting at $2,400', 240000)).toMatchObject({
      name: 'Weddings',
      from: true,
    });
    expect(read('Preise ab: € 290', 29000)).toMatchObject({ name: '', from: true });
    // "Abend" begins with "ab" and is not it.
    expect(read('Abendshooting 290 €', 29000)).toMatchObject({
      name: 'Abendshooting',
      from: false,
    });
  });

  it('keeps the words after the amount: they say what the price covers', () => {
    expect(read('Hochzeitsreportage ab 290 € pro Stunde', 29000)).toMatchObject({
      name: 'Hochzeitsreportage',
      from: true,
      note: 'pro Stunde',
    });
    expect(read('Business-Porträt 190 € zzgl. MwSt.', 19000)?.note).toBe('zzgl. MwSt.');
    expect(read('Family session £250 (incl. VAT)', 25000)?.note).toBe('(incl. VAT)');
    expect(read('Porträt 120,- €', 12000)).toMatchObject({ name: 'Porträt', note: '' });
  });

  it('reads a line that is only a price, and leaves its name to what stands near it', () => {
    expect(read('290 €', 29000)).toEqual({ name: '', from: false, note: '', money: '€' });
    expect(read('ab 290,–', 29000)).toEqual({ name: '', from: true, note: '', money: '' });
    expect(read('Preis: CHF 290.–', 29000)).toMatchObject({ name: '', money: 'CHF' });
  });

  it('tells two prices on one line apart where the line itself does', () => {
    const line = 'Familienshooting 290 €, Neugeborenen-Shooting ab 340 €';
    expect(read(line, 29000)).toMatchObject({ name: 'Familienshooting', from: false, note: '' });
    expect(read(line, 34000)).toMatchObject({ name: 'Neugeborenen-Shooting', from: true });
    const hourly = 'Reportage 90 € pro Stunde; jedes weitere Bild 15 €';
    expect(read(hourly, 9000)).toMatchObject({ name: 'Reportage', note: 'pro Stunde' });
    expect(read(hourly, 1500)).toMatchObject({ name: 'jedes weitere Bild' });
  });

  it('takes a number for a price only where a currency stands next to it', () => {
    // A count of pictures, a year and a count of families are not prices, whatever a model says.
    expect(read('Familienshooting mit 20 Bildern: 290 €', 2000)).toBeUndefined();
    expect(read('Familienshooting mit 20 Bildern: 290 €', 29000)?.name).toBe(
      'Familienshooting mit 20 Bildern',
    );
    expect(
      read('Seit 2014 haben wir mehr als 1.400 Familien fotografiert.', 140000),
    ).toBeUndefined();
    expect(read('Alle Preise in Euro: Familienshooting 290', 29000)).toBeUndefined();
    // The sign after 290 is the 290's, not the 20's.
    expect(read('Familienshooting 290 € 20 Bilder inklusive', 2000)).toBeUndefined();
    expect(read('Paket 1 290 €', 29000)?.name).toBe('Paket 1');
  });

  it('never takes what somebody says in quotation marks for the studio’s price', () => {
    const remark = 'Anna schrieb: „Die 500 Euro für unsere große Familie waren es wert.“';
    expect(read(remark, 50000)).toBeUndefined();
    expect(read('"Worth every one of the 500 dollars", says Tom', 50000)).toBeUndefined();
    // A name in quotation marks is closed before the price.
    expect(read('Paket „Mini“ 90 €', 9000)?.name).toBe('Paket „Mini“');
    expect(isQuotation('> Die 500 Euro waren es wert.')).toBe(true);
    expect(isQuotation('- Familienshooting: 290 €')).toBe(false);
  });

  it('does not take what something is worth, or what is taken off, for what it costs', () => {
    // The banner on every page of the first real website this reader met.
    const banner = 'Sichern Sie sich einen Fotoshooting-Gutschein im Wert von €50 Print Guthaben.';
    expect(read(banner, 5000)).toBeUndefined();
    expect(read('Wir senden Ihren €50-Gutschein sofort per E-Mail.', 5000)).toBeUndefined();
    expect(read('Frühbucher: bis zu 50 € Rabatt', 5000)).toBeUndefined();
    expect(read('Jetzt 20 € sparen', 2000)).toBeUndefined();
    expect(read('Mini session: £20 off this month', 2000)).toBeUndefined();
    expect(read('A session worth $200', 20000)).toBeUndefined();
    // From the second real website: a credit towards an order is a value too.
    expect(read('You will receive a credit of £ 150 towards your order.', 15000)).toBeUndefined();
    expect(read('Gutschrift über 150 € auf die Bestellung', 15000)).toBeUndefined();
    // A voucher that is for sale has a price like anything else.
    expect(read('Gutschein: 50 €', 5000)).toMatchObject({ name: 'Gutschein', from: false });
    // "offizielle" begins with "off" and is not it.
    expect(read('Passfoto 15 € offizielle Vorlage', 1500)?.name).toBe('Passfoto');
  });

  it('reads the one price line of that website: nothing but "Ab" and the amount', () => {
    expect(read('Ab€149', 14900)).toEqual({ name: '', from: true, note: '', money: '€' });
  });

  it('does not read a sentence that goes on as a price line', () => {
    expect(
      read(
        'Wir nehmen uns für jedes Familienshooting im Studio oder im Park eine ganze Stunde Zeit, und das kostet bei uns 290 €',
        29000,
      ),
    ).toBeUndefined();
    expect(
      read('Für 290 € fotografieren wir bis zu acht Personen im Studio oder im Park', 29000),
    ).toBeUndefined();
  });
});

describe('a currency on a line', () => {
  it('is a sign, or a word of its own', () => {
    expect(namesCurrency('290 €', 'EUR')).toBe(true);
    expect(namesCurrency('290 euro', 'EUR')).toBe(true);
    expect(namesCurrency('chf 290', 'CHF')).toBe(true);
    expect(namesCurrency('£120', 'GBP')).toBe(true);
    // "Friseur" ends in "eur", and "Europa" begins with "euro".
    expect(namesCurrency('friseur und make-up 90', 'EUR')).toBe(false);
    expect(namesCurrency('europaweit 90', 'EUR')).toBe(false);
    expect(namesCurrency('290 €', 'GBP')).toBe(false);
  });
});

describe('reading an amount from a line', () => {
  const amounts = (text: string): number[] => amountsIn(text).map((entry) => entry.amountMinor);

  it('says where each one stands, so the words around it can be read', () => {
    expect(amountsIn('ab 340,00 €')).toEqual([{ amountMinor: 34000, index: 3, length: 6 }]);
  });

  it('knows how euros, pounds and francs are written', () => {
    expect(amounts('290 €')).toEqual([29000]);
    expect(amounts('ab 340,00 €')).toEqual([34000]);
    expect(amounts('1.890 Euro')).toEqual([189000]);
    expect(amounts('£1,890.00')).toEqual([189000]);
    expect(amounts('CHF 1’250.50')).toContain(125050);
    expect(amounts('49,50')).toEqual([4950]);
    expect(amounts('290,-')).toEqual([29000]);
  });

  it('reads a spaced number both ways, because a site can mean either', () => {
    expect(amounts('Paket 1 290 €').sort((a, b) => a - b)).toEqual([29000, 129000]);
  });

  it('finds every number of a line, so the count of pictures is not the price', () => {
    expect(amounts('20 Bilder für 290 €')).toEqual([2000, 29000]);
  });

  it('makes nothing of what is not money', () => {
    expect(amounts('1.2345')).toEqual([]);
    expect(amounts('ohne Zahl')).toEqual([]);
  });
});
