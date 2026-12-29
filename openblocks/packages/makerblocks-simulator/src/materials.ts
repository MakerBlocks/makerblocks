/** What something is made of: how heavy it is and how well it grips. */
export interface Material {
  /** Grams in a cubic centimetre. */
  density: number
  /** Friction against the table, 0 to 1 and a little more. */
  grip: number
  /** Whether its own grip counts whatever it touches: everything slides on ice. */
  isDeciding?: boolean
  /** How much of its speed it keeps when it hits something, 0 to 1. */
  bounce?: number
  /** The colour of a thing made of it that has none of its own. */
  color?: string
  /** Soft and rough: an ultrasonic sensor hears no echo from it. */
  isSoft?: boolean
  /** Light goes through it, a laser's too. */
  isClear?: boolean
  /** Whether a magnet pulls at it; a magnet also pulls at other magnets. */
  magnetic?: 'magnet' | 'iron'
}

/** The materials a world object can have, in the order they are offered. */
export const MATERIALS: Readonly<Record<string, Material>> = {
  wood: { density: 0.6, grip: 0.5, color: '#d9a066' },
  plastic: { density: 0.9, grip: 0.4 },
  rubber: { density: 1.1, grip: 1, bounce: 0.6, color: '#4a4f5c' },
  foam: { density: 0.05, grip: 0.8, color: '#f3d9a8', isSoft: true },
  steel: { density: 7.8, grip: 0.4, color: '#9aa3b0', magnetic: 'iron' },
  magnet: { density: 5, grip: 0.4, color: '#c23a3a', magnetic: 'magnet' },
  ice: { density: 0.9, grip: 0.03, isDeciding: true, color: '#bfe3f5', isClear: true },
  glass: { density: 2.5, grip: 0.3, color: '#d5eef0', isClear: true },
}

/** Building pieces are full of holes. */
export const PIECE: Material = { density: 0.6, grip: 0.6 }
/** Boards, servos and other wired parts. */
export const PART: Material = { density: 1.35, grip: 0.4 }
/** What everything stands on: slippery, so that what lies on it decides. */
export const TABLE_GRIP = 0.3
/** A gripper's jaws have soft pads. */
export const PADS_GRIP = 0.9
