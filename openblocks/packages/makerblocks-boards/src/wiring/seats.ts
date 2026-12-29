/**
 * Parts in the holes of another part (a breadboard, docs/design-wiring.md "Breadboards"): every leg is in a hole and joined to it, as
 * if by a wire. A part takes its seat where it is put down when all its legs meet free holes; from then on it goes
 * where the holes go, until it is lifted out.
 */
import { flipLayout, layoutPart, rotateLayout, type PartLayout } from './geometry'
import type { Catalogue, Diagram, DiagramPart, DiagramSeat, PartDefinition } from './types'

const places = new WeakMap<PartLayout, Map<string, string>>()
const keyOf = (x: number, y: number): string => `${Math.round(x * 1000)},${Math.round(y * 1000)}`

/**
 * The pins of a part that are holes for other parts' legs.
 * @param part - the part definition
 * @returns their ids, none for most parts
 */
export const holesOf = (part: PartDefinition): string[] =>
  part.headers.filter((header) => header.holes).flatMap((header) => header.pins)

const holeAt = (part: PartDefinition, layout: PartLayout, x: number, y: number): string | undefined => {
  let map = places.get(layout)
  if (!map) {
    map = new Map(holesOf(part).map((id) => [keyOf(layout.pins[id].x, layout.pins[id].y), id]))
    places.set(layout, map)
  }
  return map.get(keyOf(x, y))
}

const layouts = new WeakMap<PartDefinition, Map<string, PartLayout>>()
const layoutFor = (part: PartDefinition, instance: DiagramPart): PartLayout => {
  const known = layouts.get(part) ?? new Map<string, PartLayout>()
  layouts.set(part, known)
  const key = `${instance.rotation ?? 0}${instance.flip ? 'f' : ''}`
  let layout = known.get(key)
  if (!layout) {
    const flat = layoutPart(part)
    layout = rotateLayout(instance.flip ? flipLayout(flat) : flat, instance.rotation ?? 0)
    known.set(key, layout)
  }
  return layout
}

/**
 * The first pin of a part: the one a seat names the hole of.
 * @param part - the part definition
 * @returns its id
 */
const firstPin = (part: PartDefinition): string => part.headers[0].pins[0]

/**
 * The pins a seat joins.
 * @param seat - one of the diagram's seats
 * @param parts - the diagram's placed parts
 * @param catalogue - the part definitions by id
 * @returns the pairs of pin references, leg and hole; none when a part or the hole is not there
 */
export function joinSeat(seat: DiagramSeat, parts: readonly DiagramPart[], catalogue: Catalogue): [string, string][] {
  const instance = parts.find((p) => p.id === seat.part)
  const host = parts.find((p) => p.id === seat.into)
  const part = instance && catalogue[instance.part]
  const holed = host && catalogue[host.part]
  if (!part || !holed) return []
  const layout = layoutFor(part, instance)
  const board = layoutFor(holed, host)
  const hole = Object.hasOwn(board.pins, seat.hole) ? board.pins[seat.hole] : undefined
  if (!hole) return []
  const first = layout.pins[firstPin(part)]
  return Object.entries(layout.pins).flatMap(([id, pin]): [string, string][] => {
    const into = holeAt(holed, board, hole.x + pin.x - first.x, hole.y + pin.y - first.y)
    return into ? [[`${seat.part}:${id}`, `${seat.into}:${into}`]] : []
  })
}

/**
 * The seat a part would take where it is: every leg meets a hole of one other part that no other leg is in.
 * @param diagram - the placed parts and their seats
 * @param catalogue - the part definitions by id
 * @param id - the instance
 * @returns the seat and the pin references of the holes it takes, or null
 */
export function seatFor(
  diagram: Diagram,
  catalogue: Catalogue,
  id: string,
): { seat: DiagramSeat; holes: string[] } | null {
  const instance = diagram.parts.find((p) => p.id === id)
  const part = instance && catalogue[instance.part]
  if (!part || holesOf(part).length > 0) return null
  if ((diagram.plugs ?? []).some((plug) => plug.part === id)) return null
  const layout = layoutFor(part, instance)
  const first = layout.pins[firstPin(part)]
  // The one drawn on top first.
  for (const host of [...diagram.parts].reverse()) {
    const holed = catalogue[host.part]
    if (host.id === id || !holed || holesOf(holed).length === 0) continue
    const board = layoutFor(holed, host)
    const hole = holeAt(holed, board, instance.x + first.x - host.x, instance.y + first.y - host.y)
    if (!hole) continue
    const seat = { part: id, into: host.id, hole }
    const pairs = joinSeat(seat, diagram.parts, catalogue)
    const taken = new Set(
      (diagram.seats ?? [])
        .filter((other) => other.part !== id && other.into === host.id)
        .flatMap((other) => joinSeat(other, diagram.parts, catalogue).map(([, into]) => into)),
    )
    if (pairs.length === Object.keys(layout.pins).length && pairs.every(([, into]) => !taken.has(into)))
      return { seat, holes: pairs.map(([, into]) => into) }
  }
  return null
}

const withSeats = (diagram: Diagram, seats: DiagramSeat[]): Diagram => {
  const next = { ...diagram, seats }
  if (seats.length === 0) delete (next as Diagram).seats
  return next
}

/**
 * Lets parts take the seats they were put down on, and lose the ones they are no longer on.
 * @param diagram - the diagram after a move, a turn or an addition
 * @param catalogue - the part definitions by id
 * @param ids - the instances that were put down
 * @returns the diagram with their seats
 */
export function seatParts(diagram: Diagram, catalogue: Catalogue, ids: readonly string[]): Diagram {
  return ids.reduce((next, id) => {
    const others = (next.seats ?? []).filter((seat) => seat.part !== id)
    const found = seatFor(withSeats(next, others), catalogue, id)
    return found || others.length !== (next.seats ?? []).length
      ? withSeats(next, found ? [...others, found.seat] : others)
      : next
  }, diagram)
}

/**
 * Puts every seated part where its holes are.
 * @param diagram - the placed parts and their seats
 * @param catalogue - the part definitions by id
 * @returns the diagram with those parts moved; the same object when none had to
 */
export function placeSeated(diagram: Diagram, catalogue: Catalogue): Diagram {
  const at = new Map<string, { x: number; y: number }>()
  for (const { part: id, into, hole } of diagram.seats ?? []) {
    const instance = diagram.parts.find((p) => p.id === id)
    const host = diagram.parts.find((p) => p.id === into)
    const part = instance && catalogue[instance.part]
    const holed = host && catalogue[host.part]
    if (!part || !holed) continue
    const pins = layoutFor(holed, host).pins
    if (!Object.hasOwn(pins, hole)) continue
    const first = layoutFor(part, instance).pins[firstPin(part)]
    const [x, y] = [host.x + pins[hole].x - first.x, host.y + pins[hole].y - first.y]
    if (x !== instance.x || y !== instance.y) at.set(id, { x, y })
  }
  if (at.size === 0) return diagram
  return { ...diagram, parts: diagram.parts.map((p) => (at.has(p.id) ? { ...p, ...at.get(p.id) } : p)) }
}
