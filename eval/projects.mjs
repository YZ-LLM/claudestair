// Real bugs in Django, a project of about 500,000 lines. `commit` is the official fix.
// The model gets the source as it was just before that commit, without the history.
// Then the official tests of that commit run on its result. It never sees them.
export const REPO = 'https://github.com/django/django'

export const TASKS = [
  {
    name: 'legend',
    commit: '817df1c4d6',
    tests: ['forms_tests'],
    prompt: 'When I render the same legend twice with my own attrs dict, the "required" css class shows up two times. Fix it.',
  },
  {
    name: 'jsonl',
    commit: 'c57c20ff4e',
    tests: ['serializers'],
    prompt: 'Loading a jsonl fixture fails for some records although dumping them worked. It seems to happen when a text was pasted from Word. Fix it in the jsonl deserializer.',
  },
  {
    name: 'timesince',
    commit: '6fa1a5a554',
    tests: ['utils_tests.test_timesince', 'humanize_tests', 'template_tests.filter_tests'],
    prompt: 'timesince is one day off for some dates, only in leap years as far as we can tell. Find the cause and fix it.',
  },
  {
    name: 'formset',
    commit: 'f0e7bd9088',
    tests: ['model_formsets', 'model_formsets_regress', 'model_forms'],
    prompt: 'Since the upgrade, some of our model formsets crash with a TypeError about reordering a query once a slice has been taken. The same querysets worked before. Fix it, the forms must keep the order of the queryset.',
  },
  {
    name: 'xor',
    commit: '77eea99b45',
    tests: ['queries', 'xor_lookups', 'expressions'],
    prompt: 'Filtering with Q(...) ^ Q(...) sometimes loses rows that should match when one side goes through a nullable relation, also when the whole condition is negated. Find the cause and fix it. Joins that can safely stay inner joins should stay inner.',
  },
  {
    name: 'negation',
    commit: '84bc44fe17',
    tests: ['expressions', 'expressions_case', 'annotations', 'lookup'],
    prompt: 'On SQLite, annotating with the negation of a nullable boolean expression gives False for rows where the value is NULL. It should stay None, like on PostgreSQL. Fix it.',
  },
  {
    name: 'migration',
    commit: 'f608b2407e',
    tests: ['migrations.test_operations', 'schema'],
    prompt: 'A migration that creates a model, adds a unique_together and removes it again leaves the table without an index it should still have, and with a foreign key in there it can crash. Find out why and fix it.',
  },
  {
    name: 'signals',
    commit: '5af01c5de6',
    tests: ['signals', 'dispatch', 'async'],
    prompt: 'Async signal receivers currently run at the same time, which breaks receivers that share a database connection. Make them run one after another in the order they were connected, for all ways of sending a signal. Clean up what is no longer needed.',
  },
]
