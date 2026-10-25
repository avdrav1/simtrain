import type { Cargo } from "../sim/industry";

export const CUBE_COLORS: [number, number, number] = [0xe6e9ec, 0xc3c8cd, 0xfafbfc];
/** Timber in yards and wagons: brown, beside Stone's pale grey; coal black, ore rust, iron grey, steel blue-grey. */
export const TIMBER_COLORS: [number, number, number] = [0xc08a52, 0x956539, 0xd9a86e];
export const CARGO_COLORS: Record<Cargo, [number, number, number]> = {
  timber: TIMBER_COLORS,
  stone: CUBE_COLORS,
  coal: [0x3a3d42, 0x2a2c30, 0x55595f],
  ore: [0x9c4a32, 0x7a3725, 0xb8644a],
  iron: [0x6f7780, 0x575e66, 0x8a939c],
  steel: [0xaab8c6, 0x8d9bab, 0xc8d4e0],
};
