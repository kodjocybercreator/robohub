/**
 * Classroom hardware readiness.
 *
 * The ESP32 device that sits in every classroom and runs the facial-scan
 * station is not installed yet. Until it is, the face layer is a promise the
 * product cannot keep, so every face surface (attendance phase, enrolment
 * page, service-layer checklist, recording) is gated behind this flag and
 * shows "No ESP32 detected" instead of opening a camera.
 *
 * SINGLE TOGGLE: flip `esp32Detected` to true when the ESP32 integration is
 * complete. Nothing else needs to change.
 *
 * The object is intentionally mutable (not a frozen constant) so tests can
 * flip it per-test and restore it afterwards.
 */
export const hardware = {
  esp32Detected: false,
}

/**
 * True when the classroom ESP32 is connected and facial scanning may run.
 *
 * Read this at render time (and inside services) rather than caching it, so a
 * flipped flag takes effect everywhere on the next render / call.
 */
export function isFaceScanAvailable(): boolean {
  return hardware.esp32Detected
}
