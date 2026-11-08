/**
 * Central image manifest.
 *
 * Every photograph used by the platform is referenced from here so assets can
 * be swapped (e.g. for commissioned shots) without touching components.
 *
 * All images are downloaded locally and served from /images — nothing is
 * hotlinked at runtime, so the UI keeps working offline and cannot break when
 * a third party changes a URL.
 *
 * Licensing: Unsplash License (free for commercial and non-commercial use).
 * See docs/ATTRIBUTION.md for the full source list.
 */
export const images = {
  /** Dark hero — students writing code together in a technology lab. */
  heroCodingLab: '/images/hero-coding-lab.jpg',
  /** Students collaborating at a workstation. */
  studentsLaptopOffice: '/images/students-laptop-office.jpg',
  /** Two students reviewing work together. */
  studentsPairLaptop: '/images/students-pair-laptop.jpg',
  /** Student on campus with laptop. */
  studentCampusLaptop: '/images/student-campus-laptop.jpg',
  /** Single student working on a laptop. */
  studentSingleLaptop: '/images/student-single-laptop.jpg',
  /** Student portrait — used for about / empty states. */
  studentPortraitNotebook: '/images/student-portrait-notebook.jpg',
  /** Students on a campus walkway using a smartphone. */
  studentsCampusPhone: '/images/students-campus-phone.jpg',
} as const

/** Alt text lives beside the image so it can never drift out of sync. */
export const imageAlt: Record<keyof typeof images, string> = {
  heroCodingLab: 'Two university students writing code together at a computer workstation in a technology lab',
  studentsLaptopOffice: 'Two students reviewing work together on a laptop in a computer lab',
  studentsPairLaptop: 'Two students collaborating over a laptop',
  studentCampusLaptop: 'A university student working on a laptop on campus',
  studentSingleLaptop: 'A student concentrating on a laptop screen',
  studentPortraitNotebook: 'A smiling university student holding a notebook and backpack',
  studentsCampusPhone: 'Students on a campus walkway, one checking a smartphone',
}
