import { describe, expect, it } from 'vitest';
import { delimiterOf, guessColumns, parseCsv, rowsOf, splitName } from './csv.ts';

describe('reading a CSV file', () => {
  it('finds the delimiter a German or an English spreadsheet wrote', () => {
    expect(delimiterOf('Vorname;Nachname;E-Mail\nA;B;c@x.example')).toBe(';');
    expect(delimiterOf('first name,last name,email')).toBe(',');
    expect(delimiterOf('first name\tlast name\temail')).toBe('\t');
    // A comma inside quotes does not count.
    expect(delimiterOf('"Huber, Eva";Graz')).toBe(';');
  });

  it('keeps quoted values whole: delimiters, doubled quotes and line breaks inside them', () => {
    const text =
      String.fromCharCode(0xfeff) +
      'Name,Notes\r\n"Huber, Eva","Said ""yes""\nand left"\r\n\r\nJana Novak,\n';
    expect(parseCsv(text)).toEqual([
      ['Name', 'Notes'],
      ['Huber, Eva', 'Said "yes"\nand left'],
      ['Jana Novak', ''],
    ]);
  });

  it('matches German and English headings to fields, each field once', () => {
    expect(
      guessColumns([
        'Vorname',
        'NACHNAME',
        'E-Mail',
        'Telefon',
        'PLZ',
        'Ort',
        'Firma',
        'UID',
        'Lieblingsfarbe',
        'Email',
      ]),
    ).toEqual([
      'firstName',
      'lastName',
      'email',
      'phone',
      'postcode',
      'city',
      'company',
      'vatId',
      null,
      null,
    ]);
    expect(guessColumns(['Full name', 'email_address', 'Zip code'])).toEqual([
      'fullName',
      'email',
      'postcode',
    ]);
  });

  it('reads the rows under the chosen columns, trimmed, without empty values', () => {
    const rows = rowsOf(
      [
        [' Eva ', 'Huber', '', 'x'],
        ['Jana', '', 'jana@x.example', 'y'],
      ],
      ['firstName', 'lastName', 'email', null],
    );
    expect(rows).toEqual([
      { firstName: 'Eva', lastName: 'Huber' },
      { firstName: 'Jana', email: 'jana@x.example' },
    ]);
  });

  it('splits a full name, also when written surname first', () => {
    expect(splitName('Anna Maria Huber')).toEqual({ firstName: 'Anna Maria', lastName: 'Huber' });
    expect(splitName('Huber, Anna')).toEqual({ firstName: 'Anna', lastName: 'Huber' });
    expect(splitName('Huber')).toEqual({ firstName: '', lastName: 'Huber' });
  });
});
