import { describe, expect, it } from 'vitest'
import { parseFlightList } from './flighty.ts'

// Mirrors flighty-mcp's formatting.format_flight_list output
const LIST = `Found 3 flights:

1. BA1388 — British Airways · LHR → EDI
  Route: London, United Kingdom → Edinburgh, United Kingdom
  Departs: Wed Apr 15 2026, 14:30 BST (actual: Wed Apr 15 2026, 14:52 BST, 22m late) · Terminal 5
  Arrives: Wed Apr 15 2026, 15:55 BST
  Seat 12A (window) · Cabin: Economy · Booking ref: ABC123

2. UA925 — United Airlines · LHR → IAD
  Route: London, United Kingdom → Washington, D.C., United States
  Departs: Mon Jun 1 2026, 13:10 BST
  Cabin: Business

3. EZY2145 — easyJet · MAN → AMS [CANCELLED]
  Route: Manchester, United Kingdom → Amsterdam, Netherlands
  Departs: Fri Jul 3 2026, 07:00 BST

(Showing 3 results starting at offset 0. More may exist — call again with offset=3.)`

describe('parseFlightList', () => {
  const flights = parseFlightList(LIST)

  it('parses every flight block and ignores the header and pagination note', () => {
    expect(flights.map((f) => f.code)).toEqual(['BA1388', 'UA925', 'EZY2145'])
  })

  it('reads route, local departure date and cabin', () => {
    expect(flights[0]).toMatchObject({
      airline: 'British Airways',
      from: 'LHR',
      to: 'EDI',
      fromCountry: 'United Kingdom',
      toCountry: 'United Kingdom',
      date: '2026-04-15',
      cabin: 'Economy',
      cancelled: false,
    })
  })

  it('takes the country after the last comma when a city contains one', () => {
    expect(flights[1]).toMatchObject({ toCountry: 'United States', date: '2026-06-01', cabin: 'Business' })
  })

  it('flags cancelled flights and tolerates a missing cabin', () => {
    expect(flights[2]).toMatchObject({ cancelled: true, cabin: null, toCountry: 'Netherlands' })
  })

  it('returns nothing for the empty message', () => {
    expect(parseFlightList('No flights found.')).toEqual([])
  })
})
