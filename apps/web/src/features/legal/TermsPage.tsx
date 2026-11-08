import { LegalLayout, Section } from './LegalLayout'

export default function TermsPage() {
  return (
    <LegalLayout
      eyebrow="Legal"
      title="Terms of Use"
      intro="The rules that apply when using the ROBOHUB Attendance System."
      updated="5 November 2026"
    >
      <Section heading="1. Acceptable use">
        <p>
          The platform is provided for legitimate academic attendance management.
          You must not attempt to circumvent verification, falsify attendance, or
          access records belonging to other users.
        </p>
      </Section>

      <Section heading="2. Your account">
        <p>
          You are responsible for keeping your credentials confidential. Lecturer and
          administrator accounts must not be shared. Students must not disclose their
          PIN to another person.
        </p>
      </Section>

      <Section heading="3. Attendance records">
        <p>
          An attendance record is created only after the platform's checks succeed.
          Submitting attendance on behalf of another student is a serious academic
          offence and is logged.
        </p>
      </Section>

      <Section heading="4. Verification limitations">
        <p>
          Bluetooth signal strength is an indicator of proximity, not proof of exact
          physical location. Relay attacks remain theoretically possible. The platform
          therefore describes results as strong evidence of classroom presence rather
          than absolute proof, and combines several independent checks to reduce risk.
        </p>
      </Section>

      <Section heading="5. Availability">
        <p>
          The service may be unavailable during maintenance. Scheduled downtime will
          be announced where possible.
        </p>
      </Section>

      <Section heading="6. Changes to these terms">
        <p>
          Terms may be updated as the platform evolves. Continued use after an update
          constitutes acceptance of the revised terms.
        </p>
      </Section>

      <Section heading="Contact">
        <p>
          Questions about these terms: <a className="font-semibold text-brand" href="mailto:support@robohub.edu.gh">support@robohub.edu.gh</a>
        </p>
      </Section>
    </LegalLayout>
  )
}
