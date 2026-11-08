import { LegalLayout, Section } from './LegalLayout'

export default function PrivacyPage() {
  return (
    <LegalLayout
      eyebrow="Legal"
      title="Privacy Policy"
      intro="How the ROBOHUB Attendance System collects, uses and protects personal information."
      updated="5 November 2026"
    >
      <Section heading="What we collect">
        <p>
          The platform records the minimum information needed to operate attendance:
          university identity details (ID, name, programme, level), class enrolment
          records, attendance sessions and confirmation timestamps.
        </p>
        <p>
          Device telemetry from registered ESP32 beacons is limited to operational
          status such as battery level and connectivity.
        </p>
      </Section>

      <Section heading="Why we collect it">
        <p>
          To confirm that a student is enrolled in a class, that an attendance session
          was active, and that the required classroom verification succeeded before a
          record is created.
        </p>
      </Section>

      <Section heading="Who can see it">
        <p>
          Lecturers see the roster and attendance status for their own class sections
          only. Administrators manage records across the platform. Students see only
          their own attendance history.
        </p>
        <p>
          Attendance reports can be exported by authorised users. Exports should be
          handled as confidential records.
        </p>
      </Section>

      <Section heading="How long we keep it">
        <p>
          Attendance records are retained for the academic year in which they were
          created, plus any period required by institutional policy. Retention
          periods are configurable by administrators.
        </p>
      </Section>

      <Section heading="Your choices">
        <p>
          You may request access to, correction of, or deletion of your personal
          information by contacting the system administrator. Deletion requests are
          balanced against the institution's obligation to maintain accurate academic
          records.
        </p>
      </Section>

      <Section heading="Design principles">
        <p>
          This platform is designed with Ghana's Data Protection Act, 2012 (Act 843)
          in mind: data is collected for a defined purpose, access is restricted by
          role, and no student information is exposed through public invitation links
          or QR codes.
        </p>
      </Section>

      <Section heading="Contact">
        <p>
          Questions about privacy: <a className="font-semibold text-brand" href="mailto:support@robohub.edu.gh">support@robohub.edu.gh</a>
        </p>
      </Section>
    </LegalLayout>
  )
}
