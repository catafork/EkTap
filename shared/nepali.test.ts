import { describe, expect, it } from 'vitest';
import { briefingText, nepaliRupees } from './nepali.js';

describe('nepaliRupees', () => {
  it.each([
    [0, 'रु. ०'],
    [5, 'रु. ०.०५'],
    [420_000, 'रु. ४,२००'],
    [1_680, 'रु. १६.८०'],
    [99_900, 'रु. ९९९'],
    [12_345_650, 'रु. १,२३,४५६.५०'],
    [1_234_567_800, 'रु. १,२३,४५,६७८'],
  ])('writes %i paisa as %s', (paisa, text) => {
    expect(nepaliRupees(paisa)).toBe(text);
  });
});

describe('briefingText', () => {
  it('says what the brief asks for', () => {
    expect(briefingText('आज', { trips: 48, earningsPaisa: 420_000, driverPaisa: 126_000 })).toBe(
      'आज ४८ ट्रिप भयो, कुल आम्दानी रु. ४,२००, चालक हिस्सा रु. १,२६०',
    );
  });
});
