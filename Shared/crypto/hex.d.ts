export const FIELD_BYTES: number

export function normalizeHex(value: string, label?: string): string
export function normalizeFieldHex32(value: string, label?: string): string
export function isFieldHex32(value: string): boolean
export function hexToBytes(value: string, label?: string): Uint8Array
export function bytesToHex(bytes: Uint8Array): string
export function fieldHexToBytes(value: string, label?: string): Uint8Array
export function bytesToFieldHex(bytes: Uint8Array): string
export function normalizeFieldHexList(values: string[], label?: string): string[]
export function flattenFieldHexList(values: string[], label?: string): Uint8Array
export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer
export function deriveProtocolElectionId(portalElectionId: string): string
