import { describe, expect, it } from 'vitest';
import {
  labReference,
  labSignatureHeader,
  orderIdOfReference,
  placingKey,
  priceOrder,
  readLabEvent,
  statusAfter,
  suggestedPrice,
  usAddressSchema,
  verifyLabSignature,
} from './prints.ts';

const ORDER = '01890000-0000-7000-8000-00000000000a';
const NOW = new Date('2026-11-23T20:00:00Z');
const SECRET = 'whsec_only_for_this_test';

describe('a print order’s price (ADR 0055)', () => {
  it('is the prints, the one shipping fee, and tax on both, rounded once', () => {
    expect(priceOrder({ unitMinor: 4_000, quantity: 2, shippingMinor: 900, taxBp: 800 })).toEqual({
      subtotalMinor: 8_000,
      taxMinor: 712,
      totalMinor: 9_612,
    });
    expect(priceOrder({ unitMinor: 1_999, quantity: 3, shippingMinor: 0, taxBp: 0 })).toEqual({
      subtotalMinor: 5_997,
      taxMinor: 0,
      totalMinor: 5_997,
    });
  });

  it('suggests double the lab’s price', () => {
    expect(suggestedPrice(1_850)).toBe(3_700);
  });
});

describe('a print order at the lab', () => {
  it('is placed with the same key every time, and named by a reference the lab keeps whole', () => {
    expect(placingKey(ORDER)).toBe(`print-order:${ORDER}`);
    expect(labReference(ORDER)).toHaveLength(32);
    expect(orderIdOfReference(labReference(ORDER))).toBe(ORDER);
    expect(orderIdOfReference('not ours')).toBeUndefined();
  });

  it('goes only forward with what the lab says', () => {
    expect(statusAfter('placed', 'accepted')).toBe('accepted');
    expect(statusAfter('accepted', 'shipped')).toBe('shipped');
    expect(statusAfter('placed', 'shipped')).toBe('shipped');
    expect(statusAfter('shipped', 'accepted')).toBeUndefined();
    expect(statusAfter('shipped', 'shipped')).toBeUndefined();
    expect(statusAfter('accepted', 'cancelled')).toBe('cancelled');
    expect(statusAfter('awaiting_payment', 'accepted')).toBeUndefined();
  });
});

describe('a US address', () => {
  const address = {
    name: 'Anna Example',
    addr1: '1 Main St',
    addr2: null,
    city: 'Springfield',
    state: 'il',
    zip: '62701',
  };

  it('takes a state by its code and a ZIP of five or nine digits', () => {
    expect(usAddressSchema.parse(address).state).toBe('IL');
    expect(usAddressSchema.safeParse({ ...address, zip: '62701-1234' }).success).toBe(true);
  });

  it('refuses what WHCC cannot ship to', () => {
    const problems = (change: Record<string, unknown>) =>
      usAddressSchema.safeParse({ ...address, ...change }).error?.issues.map((i) => i.message);
    expect(problems({ state: 'Vienna' })).toEqual(['state_unknown']);
    expect(problems({ zip: '1010' })).toEqual(['zip_invalid']);
    expect(problems({ city: ' ' })).toEqual(['city_missing']);
  });
});

describe('the lab’s event signature', () => {
  const body = JSON.stringify({ EventType: 'order.shipped' });
  const at = Math.floor(NOW.getTime() / 1000);

  it('is upper-case hex over the time and the raw body, and any v1 may match', () => {
    const header = labSignatureHeader(SECRET, body, at);
    expect(header).toMatch(/^t=\d+,v1=[0-9A-F]{64}$/);
    expect(verifyLabSignature(SECRET, header, body, NOW)).toBe('valid');
    expect(
      verifyLabSignature(
        SECRET,
        `t=${String(at)},v1=${'0'.repeat(64)},${header.split(',')[1] ?? ''}`,
        body,
        NOW,
      ),
    ).toBe('valid');
    expect(verifyLabSignature(SECRET, header.toLowerCase(), body, NOW)).toBe('valid');
  });

  it('refuses another body, another secret, an old one and none', () => {
    const header = labSignatureHeader(SECRET, body, at);
    expect(verifyLabSignature(SECRET, header, `${body} `, NOW)).toBe('mismatch');
    expect(verifyLabSignature('another', header, body, NOW)).toBe('mismatch');
    expect(verifyLabSignature(SECRET, labSignatureHeader(SECRET, body, at - 600), body, NOW)).toBe(
      'too_old',
    );
    expect(verifyLabSignature(SECRET, undefined, body, NOW)).toBe('missing');
    expect(verifyLabSignature(SECRET, 'v1=abc', body, NOW)).toBe('malformed');
  });
});

describe('what is kept of a lab event', () => {
  it('is its kind, our order, the lab’s ids and the tracking, and nothing of the address', () => {
    const facts = readLabEvent({
      EventType: 'order.shipped',
      ConfirmationId: 'sub_123',
      OrderId: 'ord_9',
      Reference: labReference(ORDER),
      ShipToAddress: { Name: 'Anna Example', Addr1: '1 Main St' },
      ShippingInfo: [
        { Carrier: 'UPS', TrackingNumber: '1Z999', TrackingUrl: 'https://track.example/1Z999' },
      ],
    });
    expect(facts).toEqual({
      eventKey: 'sub_123:ord_9:shipped',
      type: 'shipped',
      orderId: ORDER,
      submissionId: 'sub_123',
      labOrderId: 'ord_9',
      carrier: 'UPS',
      trackingNumber: '1Z999',
      trackingUrl: 'https://track.example/1Z999',
    });
    expect(JSON.stringify(facts)).not.toContain('Main St');
  });

  it('is nothing for an event of another kind, or a tracking address that is not https', () => {
    expect(readLabEvent({ EventType: 'order.weird' })).toBeUndefined();
    expect(readLabEvent('text')).toBeUndefined();
    expect(
      readLabEvent({
        EventType: 'order.shipped',
        ConfirmationId: 'sub_1',
        ShippingInfo: [{ TrackingUrl: 'javascript:alert(1)' }],
      })?.trackingUrl,
    ).toBeNull();
  });
});
