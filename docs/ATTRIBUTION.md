# Image Attribution

All photography in this project is sourced from **Unsplash** under the
[Unsplash License](https://unsplash.com/license) — free to use for commercial
and non-commercial purposes without permission (attribution appreciated).

Images are **downloaded and served locally** from `apps/web/public/images/`.
Nothing is hotlinked at runtime.

| Local file | Unsplash photo ID | Source page |
|---|---|---|
| `hero-coding-lab.jpg` | `photo-1758270704522-f091f8064a81` | https://unsplash.com/photos/1758270704522 |
| `students-laptop-office.jpg` | `photo-1758270704534-fd9715bffc0e` | https://unsplash.com/photos/1758270704534 |
| `students-pair-laptop.jpg` | `photo-1645620766046-b129a9c5f658` | https://unsplash.com/photos/1645620766046 |
| `student-campus-laptop.jpg` | `photo-1620829813947-ef4246827355` | https://unsplash.com/photos/1620829813947 |
| `student-single-laptop.jpg` | `photo-1620829813573-7c9e1877706f` | https://unsplash.com/photos/1620829813573 |
| `student-portrait-notebook.jpg` | `photo-1765650113708-260a13477f06` | https://unsplash.com/photos/1765650113708 |
| `students-campus-phone.jpg` | `photo-1648301033733-44554c74ec50` | https://unsplash.com/photos/1648301033733 |

## Selection criteria

Every image was individually reviewed before use:

- Features Black African students as the central human identity, reflecting the
  Ghanaian university context the platform is built for.
- Real photography rather than AI-generated illustration.
- Technically sound: correct focus, sufficient resolution, usable cropping.
- No images of children where a university context is implied.
- No images implying institutional endorsement.

Paid **Unsplash+** and Getty images were explicitly excluded.

## Swapping in commissioned photography

1. Replace the file in `apps/web/public/images/` using the same name.
2. Update alt text in `apps/web/src/data/images.ts`.
3. Update this table.

No component changes are required.
