import { describe, expect, it } from 'vitest'
import { cabinOf, classify } from './flights'
import type { Flight } from './types'

const flight = (over: Partial<Flight> & { distanceKm: number }): Flight & { distanceKm: number } => ({
  code: 'XX1',
  airline: 'Test',
  from: 'AAA',
  to: 'BBB',
  fromCountry: 'United Kingdom',
  toCountry: 'United Kingdom',
  date: '2026-01-01',
  cabin: null,
  ...over,
})

describe('cabinOf', () => {
  it.each([
    ['Economy', 'economy'],
    ['Premium Economy', 'premium_economy'],
    ['Club World', 'business'],
    ['Business', 'business'],
    ['First', 'first'],
    [null, 'na'],
    ['', 'na'],
  ])('%s → %s', (text, cabin) => expect(cabinOf(text)).toBe(cabin))
})

describe('classify (DESNZ flight categories)', () => {
  it('UK to UK is domestic, with no class split', () => {
    expect(classify(flight({ distanceKm: 534, cabin: 'Business' }))).toEqual({
      routeType: 'domestic',
      haul: null,
      cabinClass: 'na',
      activityId: 'passenger_flight-route_type_domestic-aircraft_type_na-distance_na-class_na-rf_included-distance_uplift_included',
    })
  })

  it('to/from the UK splits short and long haul at 3,700 km', () => {
    const short = classify(flight({ toCountry: 'France', distanceKm: 3699, cabin: 'Economy' }))
    const long = classify(flight({ toCountry: 'United States', distanceKm: 5555, cabin: 'Economy' }))
    expect(short.activityId).toContain('distance_short_haul_lt_3700km-class_economy')
    expect(long.activityId).toContain('distance_long_haul_gt_3700km-class_economy')
  })

  it('maps premium cabins onto the classes short haul actually has', () => {
    expect(classify(flight({ toCountry: 'Spain', distanceKm: 1500, cabin: 'Premium Economy' })).cabinClass).toBe('economy')
    expect(classify(flight({ toCountry: 'Spain', distanceKm: 1500, cabin: 'First' })).cabinClass).toBe('business')
    expect(classify(flight({ toCountry: 'Japan', distanceKm: 9500, cabin: 'First' })).cabinClass).toBe('first')
  })

  it('flights not touching the UK use the outside-UK factors', () => {
    const r = classify(flight({ fromCountry: 'Switzerland', toCountry: 'Germany', distanceKm: 670 }))
    expect(r.routeType).toBe('outside_uk')
    expect(r.activityId).toContain('route_type_outside_uk')
  })

  it('always includes radiative forcing', () => {
    expect(classify(flight({ toCountry: 'Italy', distanceKm: 1200 })).activityId).toMatch(/rf_included/)
  })
})
