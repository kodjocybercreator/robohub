/**
 * URL builders and share links.
 *
 * Kept together so a change of domain or route shape only ever happens in
 * one place — and so share actions stay real (no dead buttons).
 */

function origin(): string {
  return typeof window !== 'undefined' ? window.location.origin : ''
}

/** Public attendance URL encoded in a session QR code. */
export function attendanceUrl(token: string): string {
  return `${origin()}/attend/${token}`
}

/** Class enrolment invitation link (one per class). */
export function enrolmentUrl(token: string): string {
  return `${origin()}/enrol/${token}`
}

/** WhatsApp share — opens the real app with the message pre-filled. */
export function whatsappShare(text: string, phone?: string): string {
  const base = phone ? `https://wa.me/${phone.replace(/\D/g, '')}` : 'https://wa.me/'
  return `${base}?text=${encodeURIComponent(text)}`
}

/** Email share with subject and body pre-filled. */
export function mailtoShare(subject: string, body: string, address?: string): string {
  return `mailto:${address ?? ''}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

/** Plain-text enrolment message a lecturer can send to the class group. */
export function enrolmentMessage(className: string, url: string, deadline: string): string {
  return [
    `Join ${className} on ROBOHUB Attendance.`,
    '',
    'Enrol once using this link:',
    url,
    '',
    `Enrolment closes: ${deadline}`,
    '',
    'You will need your University ID and full name to confirm your identity.',
  ].join('\n')
}

/** Plain-text announcement for a live attendance session. */
export function sessionMessage(
  className: string,
  room: string,
  closesAt: string,
  url: string,
): string {
  return [
    `${className} attendance is now open in ${room}.`,
    `Scan the QR code on screen, or open: ${url}`,
    `Closes at ${closesAt}.`,
  ].join('\n')
}
