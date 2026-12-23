-- Exercise catalogue seed (37 exercises). Ids for the first nine match the supplied artwork.
-- Secondary muscles matching a group label use all of that group's map keys.
-- Named sub-muscles: Upper traps = BACK {traps}, Upper back = BACK {upper}, Lower back = BACK {lower}, Obliques = CORE {oblique}.

INSERT INTO exercise (id, name, equipment, load_mode, primary_group, primary_keys, default_sets, default_reps, default_rest_sec) VALUES
('bench-press',                'Bench press',                'BARBELL',    'TOTAL',      'CHEST',      ARRAY['chest'],         3,  8,  90),
('incline-dumbbell-press',     'Incline dumbbell press',     'DUMBBELLS',  'PER_HAND',   'CHEST',      ARRAY['chest'],         3, 10,  90),
('shoulder-press',             'Shoulder press',             'DUMBBELLS',  'PER_HAND',   'SHOULDERS',  ARRAY['shoulder'],      3, 10,  90),
('lateral-raise',              'Lateral raise',              'DUMBBELLS',  'PER_HAND',   'SHOULDERS',  ARRAY['shoulder'],      3, 12,  60),
('triceps-pushdown',           'Triceps pushdown',           'CABLE',      'TOTAL',      'TRICEPS',    ARRAY['tricep'],        3, 12,  60),
('push-up',                    'Push-up',                    'BODYWEIGHT', 'BODYWEIGHT', 'CHEST',      ARRAY['chest'],         3, 12,  60),
('dumbbell-row',               'Dumbbell row',               'DUMBBELLS',  'PER_HAND',   'BACK',       ARRAY['lats','upper'],  3, 10,  90),
('barbell-squat',              'Barbell squat',              'BARBELL',    'TOTAL',      'QUADS',      ARRAY['quad'],          3,  8, 120),
('biceps-curl',                'Biceps curl',                'DUMBBELLS',  'PER_HAND',   'BICEPS',     ARRAY['bicep'],         3, 12,  60),
('incline-bench-press',        'Incline bench press',        'BARBELL',    'TOTAL',      'CHEST',      ARRAY['chest'],         3,  8,  90),
('chest-fly',                  'Cable chest fly',            'CABLE',      'PER_HAND',   'CHEST',      ARRAY['chest'],         3, 12,  60),
('chest-press-machine',        'Chest press machine',        'MACHINE',    'TOTAL',      'CHEST',      ARRAY['chest'],         3, 10,  90),
('overhead-press',             'Overhead press',             'BARBELL',    'TOTAL',      'SHOULDERS',  ARRAY['shoulder'],      3,  8,  90),
('rear-delt-fly',              'Rear delt fly',              'DUMBBELLS',  'PER_HAND',   'SHOULDERS',  ARRAY['shoulder'],      3, 12,  60),
('face-pull',                  'Face pull',                  'CABLE',      'TOTAL',      'SHOULDERS',  ARRAY['shoulder'],      3, 15,  60),
('pull-up',                    'Pull-up',                    'BODYWEIGHT', 'BODYWEIGHT', 'BACK',       ARRAY['lats','upper'],  3,  8,  90),
('lat-pulldown',               'Lat pulldown',               'CABLE',      'TOTAL',      'BACK',       ARRAY['lats','upper'],  3, 10,  90),
('seated-cable-row',           'Seated cable row',           'CABLE',      'TOTAL',      'BACK',       ARRAY['lats','upper'],  3, 10,  90),
('barbell-row',                'Barbell row',                'BARBELL',    'TOTAL',      'BACK',       ARRAY['lats','upper'],  3,  8,  90),
('deadlift',                   'Deadlift',                   'BARBELL',    'TOTAL',      'BACK',       ARRAY['lower','traps'], 3,  5, 180),
('back-extension',             'Back extension',             'BODYWEIGHT', 'BODYWEIGHT', 'BACK',       ARRAY['lower'],         3, 12,  60),
('barbell-curl',               'Barbell curl',               'BARBELL',    'TOTAL',      'BICEPS',     ARRAY['bicep'],         3, 10,  60),
('hammer-curl',                'Hammer curl',                'DUMBBELLS',  'PER_HAND',   'BICEPS',     ARRAY['bicep'],         3, 12,  60),
('overhead-triceps-extension', 'Overhead triceps extension', 'CABLE',      'TOTAL',      'TRICEPS',    ARRAY['tricep'],        3, 12,  60),
('dip',                        'Dip',                        'BODYWEIGHT', 'BODYWEIGHT', 'TRICEPS',    ARRAY['tricep'],        3, 10,  90),
('leg-press',                  'Leg press',                  'MACHINE',    'TOTAL',      'QUADS',      ARRAY['quad'],          3, 10, 120),
('leg-extension',              'Leg extension',              'MACHINE',    'TOTAL',      'QUADS',      ARRAY['quad'],          3, 12,  60),
('walking-lunge',              'Walking lunge',              'DUMBBELLS',  'PER_HAND',   'QUADS',      ARRAY['quad'],          3, 10,  90),
('goblet-squat',               'Goblet squat',               'KETTLEBELL', 'TOTAL',      'QUADS',      ARRAY['quad'],          3, 12,  90),
('romanian-deadlift',          'Romanian deadlift',          'BARBELL',    'TOTAL',      'HAMSTRINGS', ARRAY['ham'],           3,  8, 120),
('leg-curl',                   'Leg curl',                   'MACHINE',    'TOTAL',      'HAMSTRINGS', ARRAY['ham'],           3, 12,  60),
('hip-thrust',                 'Hip thrust',                 'BARBELL',    'TOTAL',      'GLUTES',     ARRAY['glute'],         3, 10,  90),
('glute-bridge',               'Glute bridge',               'BODYWEIGHT', 'BODYWEIGHT', 'GLUTES',     ARRAY['glute'],         3, 15,  60),
('standing-calf-raise',        'Standing calf raise',        'MACHINE',    'TOTAL',      'CALVES',     ARRAY['calves'],        3, 15,  60),
('cable-crunch',               'Cable crunch',               'CABLE',      'TOTAL',      'CORE',       ARRAY['abs'],           3, 12,  60),
('hanging-leg-raise',          'Hanging leg raise',          'BODYWEIGHT', 'BODYWEIGHT', 'CORE',       ARRAY['abs'],           3, 12,  60),
('band-pull-apart',            'Band pull-apart',            'BAND',       'BODYWEIGHT', 'SHOULDERS',  ARRAY['shoulder'],      3, 15,  45);

INSERT INTO exercise_secondary_muscle (exercise_id, position, muscle_group, label, map_keys) VALUES
-- bench-press
('bench-press', 0, 'SHOULDERS', 'Shoulders', ARRAY['shoulder']),
('bench-press', 1, 'TRICEPS',   'Triceps',   ARRAY['tricep']),
-- incline-dumbbell-press
('incline-dumbbell-press', 0, 'SHOULDERS', 'Shoulders', ARRAY['shoulder']),
('incline-dumbbell-press', 1, 'TRICEPS',   'Triceps',   ARRAY['tricep']),
-- shoulder-press
('shoulder-press', 0, 'TRICEPS', 'Triceps', ARRAY['tricep']),
-- lateral-raise
('lateral-raise', 0, 'BACK', 'Upper traps', ARRAY['traps']),
-- triceps-pushdown
('triceps-pushdown', 0, 'FOREARMS', 'Forearms', ARRAY['arm']),
-- push-up
('push-up', 0, 'SHOULDERS', 'Shoulders', ARRAY['shoulder']),
('push-up', 1, 'TRICEPS',   'Triceps',   ARRAY['tricep']),
('push-up', 2, 'CORE',      'Core',      ARRAY['abs','oblique']),
-- dumbbell-row
('dumbbell-row', 0, 'BICEPS',   'Biceps',   ARRAY['bicep']),
('dumbbell-row', 1, 'FOREARMS', 'Forearms', ARRAY['arm']),
-- barbell-squat
('barbell-squat', 0, 'GLUTES',     'Glutes',     ARRAY['glute']),
('barbell-squat', 1, 'HAMSTRINGS', 'Hamstrings', ARRAY['ham']),
('barbell-squat', 2, 'BACK',       'Lower back', ARRAY['lower']),
-- biceps-curl
('biceps-curl', 0, 'FOREARMS', 'Forearms', ARRAY['arm']),
-- incline-bench-press
('incline-bench-press', 0, 'SHOULDERS', 'Shoulders', ARRAY['shoulder']),
('incline-bench-press', 1, 'TRICEPS',   'Triceps',   ARRAY['tricep']),
-- chest-fly
('chest-fly', 0, 'SHOULDERS', 'Shoulders', ARRAY['shoulder']),
-- chest-press-machine
('chest-press-machine', 0, 'SHOULDERS', 'Shoulders', ARRAY['shoulder']),
('chest-press-machine', 1, 'TRICEPS',   'Triceps',   ARRAY['tricep']),
-- overhead-press
('overhead-press', 0, 'TRICEPS', 'Triceps',     ARRAY['tricep']),
('overhead-press', 1, 'BACK',    'Upper traps', ARRAY['traps']),
-- rear-delt-fly
('rear-delt-fly', 0, 'BACK', 'Upper back', ARRAY['upper']),
-- face-pull
('face-pull', 0, 'BACK', 'Upper back',  ARRAY['upper']),
('face-pull', 1, 'BACK', 'Upper traps', ARRAY['traps']),
-- pull-up
('pull-up', 0, 'BICEPS',   'Biceps',   ARRAY['bicep']),
('pull-up', 1, 'FOREARMS', 'Forearms', ARRAY['arm']),
-- lat-pulldown
('lat-pulldown', 0, 'BICEPS',   'Biceps',   ARRAY['bicep']),
('lat-pulldown', 1, 'FOREARMS', 'Forearms', ARRAY['arm']),
-- seated-cable-row
('seated-cable-row', 0, 'BICEPS',   'Biceps',   ARRAY['bicep']),
('seated-cable-row', 1, 'FOREARMS', 'Forearms', ARRAY['arm']),
-- barbell-row
('barbell-row', 0, 'BICEPS', 'Biceps',     ARRAY['bicep']),
('barbell-row', 1, 'BACK',   'Lower back', ARRAY['lower']),
-- deadlift
('deadlift', 0, 'GLUTES',     'Glutes',     ARRAY['glute']),
('deadlift', 1, 'HAMSTRINGS', 'Hamstrings', ARRAY['ham']),
('deadlift', 2, 'FOREARMS',   'Forearms',   ARRAY['arm']),
-- back-extension
('back-extension', 0, 'GLUTES',     'Glutes',     ARRAY['glute']),
('back-extension', 1, 'HAMSTRINGS', 'Hamstrings', ARRAY['ham']),
-- barbell-curl
('barbell-curl', 0, 'FOREARMS', 'Forearms', ARRAY['arm']),
-- hammer-curl
('hammer-curl', 0, 'FOREARMS', 'Forearms', ARRAY['arm']),
-- dip
('dip', 0, 'CHEST',     'Chest',     ARRAY['chest']),
('dip', 1, 'SHOULDERS', 'Shoulders', ARRAY['shoulder']),
-- leg-press
('leg-press', 0, 'GLUTES',     'Glutes',     ARRAY['glute']),
('leg-press', 1, 'HAMSTRINGS', 'Hamstrings', ARRAY['ham']),
-- walking-lunge
('walking-lunge', 0, 'GLUTES',     'Glutes',       ARRAY['glute']),
('walking-lunge', 1, 'HAMSTRINGS', 'Hamstrings',   ARRAY['ham']),
('walking-lunge', 2, 'ADDUCTORS',  'Inner thighs', ARRAY['inner']),
-- goblet-squat
('goblet-squat', 0, 'GLUTES', 'Glutes', ARRAY['glute']),
('goblet-squat', 1, 'CORE',   'Core',   ARRAY['abs','oblique']),
-- romanian-deadlift
('romanian-deadlift', 0, 'GLUTES', 'Glutes',     ARRAY['glute']),
('romanian-deadlift', 1, 'BACK',   'Lower back', ARRAY['lower']),
-- leg-curl
('leg-curl', 0, 'CALVES', 'Calves', ARRAY['calves']),
-- hip-thrust
('hip-thrust', 0, 'HAMSTRINGS', 'Hamstrings', ARRAY['ham']),
-- glute-bridge
('glute-bridge', 0, 'HAMSTRINGS', 'Hamstrings', ARRAY['ham']),
-- cable-crunch
('cable-crunch', 0, 'CORE', 'Obliques', ARRAY['oblique']),
-- hanging-leg-raise
('hanging-leg-raise', 0, 'CORE', 'Obliques', ARRAY['oblique']),
-- band-pull-apart
('band-pull-apart', 0, 'BACK', 'Upper back', ARRAY['upper']);
