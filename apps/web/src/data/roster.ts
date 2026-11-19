/**
 * The class roster used for student sign-in.
 *
 * The index number IS the University ID: students type it on the sign-in
 * page exactly as it appears on their ID card. Comparison is tolerant of
 * punctuation (see `normaliseIndexNumber`) because the same number is
 * commonly written with dots, spaces or neither — `F.C.M.41.031.095.25`
 * and `FCM 41 031 095 25` must resolve to the same student.
 */

export interface RosterStudent {
  fullName: string
  indexNumber: string
  programme: string
  department: string
  level: number
}

const ROBOTICS = { programme: 'BSc Robotics Engineering', department: 'Robotics Engineering' }
const CYBER = { programme: 'BSc Cybersecurity', department: 'Cybersecurity' }

export const CLASS_ROSTER: RosterStudent[] = [
  { fullName: 'Floyd Aggyei', indexNumber: 'FCM.41.031.023.25', ...ROBOTICS, level: 200 },
  { fullName: 'Isaac Kwame Logo-Amudzi', indexNumber: 'FCM.41.031.095.25', ...ROBOTICS, level: 200 },
  { fullName: 'Tazovi Hajara', indexNumber: 'FCM.41.031.129.25', ...ROBOTICS, level: 200 },
  { fullName: 'Twumasi Sandra', indexNumber: 'FCM.41.031.133.25', ...ROBOTICS, level: 200 },
  { fullName: 'Hagan Lawrence Tetteh', indexNumber: 'FCM.41.031.082.25', ...ROBOTICS, level: 200 },
  { fullName: 'Hagan Luis Ethru', indexNumber: 'FCM.41.031.083.25', ...ROBOTICS, level: 200 },
  { fullName: 'Geoffrey Odjatey Kodjo', indexNumber: 'FCM.41.018.102.25', ...CYBER, level: 200 },
  { fullName: 'Lemuel Quaye', indexNumber: 'FCM.41.018.154.25', ...CYBER, level: 200 },
]

/**
 * Fold an index number to its comparison form: upper-case with every
 * separator removed, so dots, spaces and slashes never decide whether a
 * student is recognised.
 */
export function normaliseIndexNumber(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/** True when the typed ID matches a roster index number. */
export function matchesIndexNumber(typed: string, stored: string): boolean {
  return normaliseIndexNumber(typed) === normaliseIndexNumber(stored)
}
