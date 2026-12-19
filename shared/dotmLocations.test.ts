import { describe, expect, it } from 'vitest';
import {
  bearingDegrees,
  cardinalDirection,
  findCityHubByName,
  findNearestNepalCity,
  orientRouteFromOrigin,
  placesMatch,
  resolveHeading,
} from './dotmLocations.js';

describe('dotmLocations', () => {
  it('matches Nepal DoTM spelling variants accurately', () => {
    expect(placesMatch('Rajviraj', 'Rajbiraj')).toBe(true);
    expect(placesMatch('Bardivas', 'Bardibas')).toBe(true);
    expect(placesMatch('Walling', 'Waling')).toBe(true);
    expect(placesMatch('Itahari', 'Itahari Sub-Metropolitan')).toBe(true);
    expect(placesMatch('Itahari', 'Pokhara')).toBe(false);
    expect(findCityHubByName('tansen')?.name).toBe('Palpa');
  });

  it('finds the nearest verified Nepal city from GPS coordinates', () => {
    const itahari = findNearestNepalCity({ lat: 26.665, lng: 87.28 });
    expect(itahari.city.name).toBe('Itahari');
    expect(itahari.distanceMetres).toBeLessThan(1000);

    const ktm = findNearestNepalCity({ lat: 27.7, lng: 85.32 });
    expect(ktm.city.name).toBe('Kathmandu');
  });

  it('automatically flips DoTM routes when the user is at the stored destination', () => {
    const route = {
      origin: 'Rajviraj',
      destination: 'Itahari',
      route: 'Rajviraj-Inaruwa-Itahari',
    };
    const oriented = orientRouteFromOrigin(route, 'Itahari');
    expect(oriented).toEqual({
      origin: 'Itahari',
      destination: 'Rajviraj',
      route: 'Itahari-Inaruwa-Rajviraj',
      reversed: true,
    });
    expect(orientRouteFromOrigin(route, 'Itahari', true).reversed).toBe(false);
    expect(orientRouteFromOrigin(route, 'Rajbiraj').reversed).toBe(false);
  });

  it('computes compass bearings, cardinal directions, and MDN-safe heading', () => {
    const north = bearingDegrees({ lat: 26.6, lng: 87.28 }, { lat: 26.7, lng: 87.28 });
    expect(Math.round(north)).toBe(0);
    expect(cardinalDirection(north, 'en')).toBe('N');
    expect(cardinalDirection(90, 'en')).toBe('E');
    expect(cardinalDirection(270, 'ne')).toBe('प');

    expect(
      resolveHeading(180, 0.2, { lat: 26.66, lng: 87.28 }, { lat: 26.66, lng: 87.28 }),
    ).toBeNull();
    expect(
      resolveHeading(180, 5.0, { lat: 26.66, lng: 87.28 }, { lat: 26.66, lng: 87.28 }),
    ).toBe(180);
    const derived = resolveHeading(null, null, { lat: 26.66, lng: 87.28 }, { lat: 26.67, lng: 87.28 });
    expect(derived).not.toBeNull();
    expect(cardinalDirection(derived ?? 0, 'en')).toBe('N');
  });
});
