# v5 visual review · T2 baseline · 23 December 2026

**0 of 68 theme captures match.** All 34 states need changes in both themes. Review the [T1 route and screenshot index](../evidence/v5-ui/README.md) at the baseline revision, before replacement captures.

I checked all 68 PNG dimensions (400 × 872), paired day and dark captures with the corresponding 66 reference PNGs, and checked boards.pdf pages 1–11 and walkthrough.pdf via spec/screens.json. For s59 the walkthrough itself supplies both references (day p104, dark p17). Targets below come from spec/tokens.json and spec/BEHAVIOUR.md in Health-App-Handoff-v5. This is a visual review of captured states. No inference about unshown interactions or backend availability. Simulated status bars and gesture indicators are excluded. Use populated fixtures for comparisons and keep honest production gaps.

Each **B** is a blocking verdict for that theme. Read fixes from left to right, in section order. Shared requirements apply to each named row. Colour pairs are day / dark.

## Shared blockers

- **B · Shell** Remove the extra underlined NutriTrack/settings strip from the mobile composition. Use one header, 66 high on roots, 61 on Sleep and 58 on details. Align the date pill within the header where shown. Place appearance (36 diameter, 20 glyph) on roots and Sleep summary states. Reserve tab navigation for roots, with 51 × 29 active pill and 21 glyph. Keep access to settings elsewhere.
- **B · Hierarchy** Restore 21 gutters, 358 content width, 21 card radius, 17 inset and 12 gap. Root titles use DM Sans 35/750 tracking −1.75, sections 20/725 tracking −0.78, body Inter 14/400 tracking −0.3. Use base surfaces #F6F6F5 / #101114 and cards #FFFFFF / #1F2025 outside themed sections. Use 43-high segmented controls with 4 padding, radius 14 and selected radius 10. Fixed primary actions are 54 high, radius 17.

## 1 · Sleep (boards 1 and 4, plus walkthrough)

- **B · s41, s52, s59** The opaque dark wash covers even the day illustration. Restore the light sky / night sky hero, 123 high, y offset −8, radius 22. Put Time asleep, 36/750 duration with separate units, target and progress above the separate three-stat strip (time in bed, efficiency, debt). Move goal percentage out of that strip. Use Sleep surfaces #F6F6F8 / #101115, cards #FFFFFF / #1F2026, action #6244C2 / #C6ADFF, progress #6D4BD9 / #C5ACFF.
- **B · s41, s52, s57, s59** Restore stage connectors, rounded bands, vertical guides and five clock ticks from 23:06 to 07:04. Use 16 panel inset, 326 × 175 plot, stage height 138, x 46–321, band fraction 0.70, with s52 and s57 exceptions below. Keep the four stage labels readable.
- **B · same four states plus s45, s46** Restore the titled five-card row with icon, label, value and unit in that order. Cards are 99 high, radius 17, gap 7, icon 18. Use DM Sans 20/725 values, Inter 10.5/520 labels and 11/500 units. Sleep icons #7551CF / #BDA4FF. Show All vitals on Sleep states and the compact Sleep stress sparkline row below the averages on s41, s52, s59. Remove the oversized link stack from that position.

| State | Day | Dark | Required changes |
|---|---|---|---|
| s41 Sleep | B | B | Use left-aligned Sleep 30/750, inline theme and date. Put Breakdown at chart top right. Move Movement beside the lower overlay hint. Restore Overnight averages and stress within the first viewport. |
| s52 Heart at 03:21 | B | B | Replace compound heading with heart icon, Heart rate and bpm plus Breakdown. Constrain plot to x 293 on right, restore 48–60 axis at 4 bpm steps, 2.4 line #C92F51 / #FF8299 with 5 halo and stage opacity 0.74. Keep 03:21 · Light · 56 bpm together at left and Movement at right. Use a heart icon and check on selected 54 bpm average. |
| s57 Sleep stages | B | B | Replace Stage breakdown header with Sleep stages and date. Use Sleep timeline with interval instead of Movement. Plot 326 × 192, stage height 155. Compact Time in each stage to four 10-high bars with duration, percentage and marker, one shared previous-week key, 7 h 58 min in bed. Remove duplicate minutes and repeated key so all five averages fit. |
| s59 Movement | B | B | Use single Movement heading and Breakdown link. Draw narrow separated relative bars #008878 / #61E6CC. Replace wrapped toggle and prose with intensity key at bottom left and selected Movement × pill at right. |
| s43 Sleep debt | B | B | Put date range in header, estimated shortfall and 7 nights badge above paired totals. Replace horizontal Nights list with seven signed purple/green columns around dashed 8 h target. Replace isolated statistics with How it adds up rows for 1 h 55 min shortfall, −24 min extra, 1 h 31 min remaining. |

## 2 · Health and trends (boards 3–6)

| State | Day | Dark | Required changes |
|---|---|---|---|
| s12 Health | B | B | Restore sync row and stacked full-width illustrated Sleep then Stress with spark bars. Restore Latest vitals icons and 110-high cards. Activity needs three separated columns with steps and active progress, total energy and captions. Move explanatory copy and week strip below this composition. |
| s42 Stress | B | B | Move explanatory panel below data. Add timestamped 36/100 and Moderate chip, five time ticks, extrema/average row (18, 41, 78). Replace three tracks with one stacked duration bar, 2 h 34 min total and keyed rows. Low/moderate/high #1B9D88/#F2A13C/#F26949 and #4ED8B2/#FFB659/#FF7863. |
| s44 Sleep stress | B | B | Title Sleep stress, purple During sleep selection and Low badge. Show average 18/100, clock ticks, lowest 7, highest 41 and asleep 7 h 42 min under plot. Use one duration stack (7 h 12 min + 30 min) and bottom note. Sleep low/moderate #8062DA/#F89F61 and #AC8FFF/#FFAB74. |
| s45 Overnight vitals | B | B | Replace trend/list and full-width CTA with Sleep averages segment, overnight interval, selectable five cards and filled heart trace 23:06–07:04 with average/min/max 54/49/58. Add 7-day trend and overlay rows then Sleep summary return. |
| s46 Vitals | B | B | Use Vitals title and Latest readings segment, sync label and five cards. Show 07:04–09:38 trace with latest/min/max 72/62/90, trend and overlay links then Health summary return. |

**B · s47–s51** Remove latest/sleep selector, All vitals list and fixed overlay button from these detail compositions. Add icon tile, timestamp pill and smaller unit to latest card. Restore date range, legend above graph, four labelled horizontal guides, day ticks and solid metric line with filled points versus muted dashed sleep line with hollow points. Below it show Last night with three statistics, shaded intranight trace and time axis, then All vitals and Sleep details links. Values below are fixture targets in average/min/max order.

| State | Day | Dark | Metric-specific changes |
|---|---|---|---|
| s47 Heart rate | B | B | Add resting rate 58 below 72 bpm, 09:38. Use #E04C61 / #FF7C91 and 54/49/58 bpm overnight. |
| s48 HRV | B | B | Shorten title to HRV, expand description below 58 ms, 09:30. Use #8051CF / #BD9BFF and 64/58/71 ms overnight. |
| s49 Blood oxygen | B | B | Add Oxygen saturation (SpO₂) below 98%, 09:34. Use #337CE1 / #77BAFF and 97/95/98% overnight. |
| s50 Respiratory rate | B | B | Reduce oversized breaths/min beside 14.8, 09:32. Add Breaths per minute caption. Use #008F7E / #5DE0C4 and 13.6/13.1/14.3 overnight. |
| s51 Temperature | B | B | Add Body temperature under 36.6 °C, 09:20. Use #EA672C / #FF9C62 and 36.3/36.1/36.5 °C overnight. |

## 3 · Today and Nutrition (boards 2, 3, 7)

**B · s11, s13–s15, s32, s58** Extend Nutrition styling through the entire screen, especially detail screens currently on neutral surfaces. Use surface stops #E4F3E8 → #F2F7F3 → #F3F7F4 / #13231B → #0F1412 → #0F1211, cards #FFFFFF / #1B2320 and actions #0D794D / #75E3AA. Search height 49, radius 15, scan width 51, thumbnails 46, meal rows 59. Ensure dark controls contrast with the card.

| State | Day | Dark | Required changes |
|---|---|---|---|
| s10 Today | B | B | Replace greeting/week strip with Today and date. Enlarge 966 kcal ring, put eaten/goal alongside, macros in three columns below. Restore Training heading and illustrated Push day banner before Activity & vitals. Pair active kcal and steps with heart/sleep footer. Move hydration and weight below these. |
| s11 Nutrition | B | B | Replace Food Diary/streak with Nutrition/date. Hero needs Nutrients link, 1,234 / 2,200 kcal and readable labelled macros with progress. Use #0D402D → #116042 / #183E30 → #185337. Remove duplicate Food Summary and timeline heading. Follow search/scan immediately with illustrated Breakfast, Lunch and Snacks cards. |
| s13 Add food | B | B | Replace lookup landing form with close/title/meal pill, search, scan row, Recent/Favourites/My foods selector and seven thumbnail rows with amount, kcal and add control. |
| s14 Food details | B | B | Replace blank rectangle with centred 175 photo and centred name/per-100 g line, back and favourite. Use amount stepper with 150 g and Snacks selector. Current ml conversion yields a different portion. Show energy 120 kcal, macros, micronutrient row and fixed Add to snacks. |
| s58 Food search | B | B | Capture populated Yogurt query. Replace Quick add and mode form with search/clear, scan, All foods/Brand/Serving chips, recent match and five illustrated results with portions and kcal. |
| s32 Snack added | B | B | Apply s11 layout. Replace search row with slim success/Undo strip beneath updated 1,354 kcal hero. Show 225 kcal Snacks including new 150 g, 120 kcal yogurt within viewport. |
| s15 Daily nutrients | B | B | Replace date row with Today/7 days/30 days selector and subtitle, add header filter. Show intake/goal headings and right-aligned percentages. Use populated vitamin and mineral groups in preview, green and lime progress (#0F8B5A, #6D9824 / #70E6A3, #D3E77A). Preserve additional and unknown nutrients in production. |

## 4 · Training (boards 8–11)

**B · Training** Apply the shared shell and hierarchy. Use action #FF5B27 / #FF8355 with ink #171717 / #21150F for primary controls. Exercise thumbnails 51. Anatomy primary #FF5725 / #FF7043 and secondary #FFAD82 / #FFC09B. Preserve real session state and production functionality when staging previews.

| State | Day | Dark | Required changes |
|---|---|---|---|
| s1 Training | B | B | Capture pre-start state with history and plus icons, week selector, 202-high radius 24 hero, bright image and white View workout. Show two My plans rows before This week with workouts, time and volume. Move shortcut list lower. |
| s2 Push day | B | B | Show pre-session Strength split header, edit action, Push day metadata, muscle legend with paired diagrams, five illustrated exercise rows and fixed Start workout. Current capture is already logging sets. |
| s3 Log bench press | B | B | Show one focused exercise, top Finish, progress, timer, illustration and info. Put Previous in its own column. Fields 41 high, radius 11, done fill #ECF7F1 / #1D4438 and ink #1B5245 / #AFF2D5. Add full-width Add set, visible rest strip with +15 s and Skip, fixed Next exercise. |
| s4 New plan | B | B | Capture populated Strength split draft. Use close and large title, stacked name/start/duration rows, circular weekday toggles and four weekly schedule rows above Save plan. |
| s5 Edit workout | B | B | Capture workout-level editor instead of Edit plan. Show workout name/day, five reorderable illustrated rows with sets/reps/rest and overflow, Add exercise and Save workout. |
| s6 Add exercises | B | B | Use Add exercises title, compact search, dropdown filters and sliders. Show selected count, five checked items, remaining plus buttons and fixed Done. |
| s16 Muscle group | B | B | Present dedicated filter state with Clear, paired anatomy highlighting chest, checked Chest chip, three results with two selected and fixed Apply filter. Current capture only filters inline. |
| s7 Exercise details | B | B | Restore history action, large Bench press title and metadata above illustration. Put legend left of diagrams, then sets/reps/rest steppers and fixed Save exercise. Move history into s18. |
| s17 Weekly coverage | B | B | Show Plan overview with edit, Strength split metadata and Schedule/Muscles switch. Keep diagrams, change key to 3/6/9+ and use nine compact proportional Weekly sets bars. Bands #FFD0B5/#FF9355/#F9501C and #FFDBC1/#FF9B60/#FF612B. Retain access to completed values separately. |
| s8 Workout summary | B | B | Restore close/share and unified dark completion card with check, date, plan, duration, sets and volume. Follow with trophy and delta, three muscle bars, compact activity rows and fixed Done. |
| s9 Workout history | B | B | Add calendar, large title, Volume/Duration/Sets switch, dated weekly total and six-column chart with highlighted final week. Show filter and recent workout rows with duration and aligned kg totals below. |
| s18 Exercise history | B | B | Capture dedicated history from top, without clipped anatomy. Add Bench press metadata, 6 weeks/3 months/1 year control, heaviest-set kg card with change badge, six-point filled chart and four compact recent sets with Best marker. |

Re-review Sleep first, then the remaining Health screens, Today/Nutrition and Training. Supply both themes for every affected state including shared shell changes. No state is signed off on the baseline.

**Overall verdict — not accepted.**
