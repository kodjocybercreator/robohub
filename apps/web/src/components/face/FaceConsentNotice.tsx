import { useState } from 'react'
import { ShieldCheck, Fingerprint, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { FACE_CONSENT_PURPOSE, FACE_ENROLMENT_EXPLANATION } from '@/services/biometrics'

/**
 * Informed biometric consent — shown before the camera ever opens.
 *
 * The exact explanation and purpose clause come from the service module so
 * every surface (enrolment page, attendance flow) presents identical copy,
 * and the consent version recorded with the decision is the one displayed.
 */
export function FaceConsentNotice({
  consentVersion,
  compact = false,
  onAccept,
  onDecline,
  declineLabel = 'I cannot or do not wish to use face verification',
}: {
  consentVersion: string
  compact?: boolean
  onAccept: () => void
  onDecline?: () => void
  declineLabel?: string
}) {
  const [agreed, setAgreed] = useState(false)

  return (
    <div className="rounded-xl border border-line bg-cream p-4">
      <p className="flex items-start gap-2.5 text-sm leading-relaxed text-muted">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
        {FACE_ENROLMENT_EXPLANATION}
      </p>

      {!compact && (
        <ul className="mt-4 space-y-2.5">
          <NoticeItem icon={<Fingerprint className="size-4" />}>
            Your face becomes a <strong className="text-ink">biometric template</strong> — an
            encrypted mathematical representation, not a photograph — stored against your
            university account and readable only by the verification service.
          </NoticeItem>
          <NoticeItem icon={<ShieldCheck className="size-4" />}>
            <strong className="text-ink">Purpose limitation:</strong> {FACE_CONSENT_PURPOSE}
          </NoticeItem>
          <NoticeItem icon={<Trash2 className="size-4" />}>
            Attempts are kept for{' '}
            <strong className="text-ink">audit and retention policy</strong> only. You can delete
            your template at any time from your profile, and lecturers can never see or download
            facial data.
          </NoticeItem>
        </ul>
      )}

      <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-white px-3.5 py-3">
        <input
          type="checkbox"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          className="mt-0.5 size-4 shrink-0 accent-brand"
        />
        <span className="text-sm leading-relaxed text-ink">
          I have read this notice and{' '}
          <strong>consent to the collection and use of my facial biometric data</strong> for
          attendance verification (consent version {consentVersion}).
        </span>
      </label>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <Button
          onClick={onAccept}
          disabled={!agreed}
          title={!agreed ? 'Tick the consent checkbox above to continue' : undefined}
          icon={<Fingerprint className="size-4" />}
        >
          Accept and open camera
        </Button>
        {onDecline && (
          <Button variant="ghost" onClick={onDecline}>
            {declineLabel}
          </Button>
        )}
      </div>
    </div>
  )
}

function NoticeItem({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 text-sm leading-relaxed text-muted">
      <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md bg-white text-brand ring-1 ring-line">
        {icon}
      </span>
      <span>{children}</span>
    </li>
  )
}
