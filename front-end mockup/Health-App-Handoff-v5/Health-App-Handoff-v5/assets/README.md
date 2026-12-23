# Asset guide

These files were exported from the v5 mockups. Choose assets that fit the target app. Keep source notices with any reused fonts and icons.

| File or directory | Use |
| --- | --- |
| `sleep/day.svg`, `sleep/dark.svg` | Matched sunrise and moonlit backgrounds with a 358 × 148 view box. Keep the left side open for live text. Health uses the full height. Sleep clips to 123 high with the artwork shifted up 8 at reference size. Preserve the aspect ratio. Prefix SVG gradient IDs when inlining multiple copies in one document. |
| `training-hero.png` | Original 1729 × 910 artwork. Crop to fill the workout banner with the athlete on the right. Place the workout name and action in native UI on the left. |
| `food/`, `exercises/` | Nine transparent 418 × 418 PNG examples per directory. Render with contain scaling, using the subject area for sizing. The catalogue maps labels to filenames. Prefer matching real catalogue media if available. These examples do not cover every food or exercise. |
| `muscles/front.svg`, `muscles/back.svg` | Original vector maps with `data-muscle` keys. Recolour paths for the selected exercise, its secondary muscles or weekly volume. Keep the corresponding muscle names and counts visible as text. |
| `icons/` | The 51 Lucide glyphs used across the mockups. Use the existing icon library when it matches. Otherwise use the SVG paths, set stroke from the appropriate token and use filled variants where shown. See `icons/LICENSE.txt`. |
| `fonts/` | DM Sans and Inter variable TTFs from the Fontsource Latin subsets. Include the two supplied font notices. Preserve fallback fonts for unsupported languages and symbols, including the subscript in SpO₂. |

The food, exercise and training hero illustrations originated in this design work. Treat them as visual assets. Exercise classifications and movement instruction should come from the app’s actual exercise library.

## Muscle path keys

| Group | Keys |
| --- | --- |
| Torso | `chest`, `abs`, `oblique`, `upper` (upper back), `lower` (lower back), `lats`, `traps` |
| Shoulders and arms | `shoulder`, `bicep`, `tricep`, `arm` (forearm) |
| Lower body | `quad`, `inner` (inner thigh), `ham`, `glute`, `calves` |

Both sides are drawn using mirrored groups. Update every matching path. The default fills are the day neutrals. In dark mode use the anatomy tokens in [tokens.json](../spec/tokens.json). Preserve the silhouette, head and untargeted areas. Keep `base` neutral. If the framework strips custom SVG attributes, generate named path groups before importing. In the example bench press, use primary `chest` and secondary `shoulder` and `tricep`.

The files under `../reference/source/` reproduce the original mockup renderer, including two source image sheets, CSS and fixed font weights. Only the offline viewer needs them.
