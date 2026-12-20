/**
 * The demo route, Kathmandu Ring Road from Kalanki to Ratnapark, as the server's
 * demo data has it. The website draws it for the ride demo; the server keeps its own.
 */
export const DEMO_ROUTE_STOPS = [
  { name: 'Kalanki', nameNe: 'कलंकी', lat: 27.6934, lng: 85.2811 },
  { name: 'Balkhu', nameNe: 'बल्खु', lat: 27.6845, lng: 85.2966 },
  { name: 'Ekantakuna', nameNe: 'एकान्तकुना', lat: 27.6683, lng: 85.3077 },
  { name: 'Satdobato', nameNe: 'सातदोबाटो', lat: 27.6589, lng: 85.3243 },
  { name: 'Gwarko', nameNe: 'ग्वार्को', lat: 27.6669, lng: 85.333 },
  { name: 'Koteshwor', nameNe: 'कोटेश्वर', lat: 27.6788, lng: 85.3496 },
  { name: 'Tinkune', nameNe: 'तीनकुने', lat: 27.6866, lng: 85.3466 },
  { name: 'Baneshwor', nameNe: 'बानेश्वर', lat: 27.6889, lng: 85.336 },
  { name: 'Maitighar', nameNe: 'माइतीघर', lat: 27.6946, lng: 85.32 },
  { name: 'Ratnapark', nameNe: 'रत्नपार्क', lat: 27.7056, lng: 85.3149 },
] as const;

export type DemoStop = (typeof DEMO_ROUTE_STOPS)[number];
