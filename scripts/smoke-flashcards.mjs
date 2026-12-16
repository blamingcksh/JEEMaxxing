import assert from 'node:assert/strict';
import {
    parseYaml,
    exportCardsToYaml,
    exportCardsToJson,
    parseFlashcardsImport,
    planFlashcardImportDiff,
    applyFlashcardImport,
    parseClozeSegments,
    previewCardIntervals,
    gradeFlashcard,
    getCardDueState,
    buildStudyQueue,
    computeChapterFlashcardStats,
    buildFlashcardScheduleMap,
    checkQuickAnswer,
    checkClozeInput,
} from '../flashcards-core.js';

let passed = 0;
function test(name, fn) {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
}

console.log('Running flashcards-core smoke tests...');

test('YAML parses block scalars, LaTeX backslashes, nested steps, flow arrays, comments', () => {
    const yaml = `
deck: Rotational Mechanics # ignored for routing, kept as tag
cards:
  - id: rot-01
    type: basic
    subtopic: Rolling
    front: |
      Acceleration down an incline of angle $\\theta$:
      $$a = ?$$
    back: |
      $$a = \\frac{g\\sin\\theta}{1 + k^2/R^2}$$
    hints:
      - Use $I = m k^2$
      - Apply $a = \\alpha R$
    trap: Static friction only!
    tags: [rolling, incline]
  - id: rot-02
    cloze: |
      Angular momentum is conserved when {{c1::$\\vec{\\tau}_{\\text{ext}} = 0$::condition}}.
    tags: [conservation]
  - id: rot-03
    front: Derive rolling kinetic energy
    steps:
      - label: Split KE
        content: $K = K_{\\text{trans}} + K_{\\text{rot}}$
      - label: Substitute
        content: $K = \\frac{1}{2}mv^2(1 + k^2/R^2)$
  - id: rot-04
    type: check
    checkKind: numeric
    front: For a solid sphere, what is $k^2/R^2$?
    answer: 0.4
    tolerance: 0.01
`;
    const parsed = parseYaml(yaml);
    assert.equal(parsed.deck, 'Rotational Mechanics');
    assert.equal(parsed.cards.length, 4);
    assert.ok(parsed.cards[0].back.includes('\\frac{g\\sin\\theta}{1 + k^2/R^2}'));
    assert.deepEqual(parsed.cards[0].tags, ['rolling', 'incline']);
    assert.equal(parsed.cards[2].steps.length, 2);
    assert.equal(parsed.cards[2].steps[0].label, 'Split KE');
    assert.equal(parsed.cards[3].answer, 0.4);
});

test('Universal importer strictly routes to target chapter irrespective of file deck name', () => {
    const yaml = `
deck: Some Totally Different Deck Name
cards:
  - q: What is Gauss law?
    a: $\\oint \\vec{E}\\cdot d\\vec{A} = q_{\\text{in}}/\\varepsilon_0$
    chapter: Wrong Chapter Name
`;
    const res = parseFlashcardsImport(yaml, {
        subject: 'physics',
        chapter: 'Electrostatics',
    });
    assert.equal(res.ok, true);
    assert.equal(res.format, 'yaml');
    assert.equal(res.cards.length, 1);
    assert.equal(res.cards[0].subject, 'physics');
    assert.equal(res.cards[0].chapter, 'Electrostatics');
    // Source deck/chapter preserved as tag!
    assert.ok(res.cards[0].tags.some(t => t.startsWith('deck:')));
});

test('Markdown importer handles frontmatter, headings, Q::A, cloze, and Q:/A: blocks', () => {
    const md = `---
deck: Organic Master
tags: [jee-adv]
---
# Named Reactions

Cannizzaro requires :: No alpha-H aldehyde

In Sandmeyer reaction, {{c1::diazonium salt}} reacts with {{c2::CuCl/HCl::reagent}}.

**Q:** What is the intermediate in Reimer-Tiemann?
**A:** Dichlorocarbene ($:CCl_2$)
**Trap:** Electrophile is neutral, not charged!
`;
    const res = parseFlashcardsImport(md, { subject: 'chemistry', chapter: 'Aldehydes' });
    assert.equal(res.ok, true);
    assert.equal(res.format, 'markdown');
    assert.equal(res.cards.length, 3);
    assert.equal(res.cards[0].type, 'basic');
    assert.equal(res.cards[0].subtopic, 'Named Reactions');
    assert.equal(res.cards[1].type, 'cloze');
    assert.equal(res.cards[2].trap, 'Electrophile is neutral, not charged!');
    assert.ok(res.cards.every(c => c.chapter === 'Aldehydes' && c.subject === 'chemistry'));
});

test('CSV and TSV importer auto-detects delimiters, quoted fields, and headers', () => {
    const tsv = `Front\tBack\tTags\n"What is $i^2$?"\t"-1"\tcomplex,basics\n"Euler's formula"\t"$e^{i\\theta}=\\cos\\theta+i\\sin\\theta$"\tidentities`;
    const res = parseFlashcardsImport(tsv, { subject: 'maths', chapter: 'Complex Numbers' });
    assert.equal(res.ok, true);
    assert.equal(res.format, 'tsv');
    assert.equal(res.cards.length, 2);
    assert.equal(res.cards[0].front, 'What is $i^2$?');
    assert.deepEqual(res.cards[0].tags.slice(0, 2), ['complex', 'basics']);

    const csv = `front,back,trap\n"Work in isothermal, reversible","$nRT\\ln(V_2/V_1)$","Use Kelvin!"`;
    const res2 = parseFlashcardsImport(csv, { format: 'csv', subject: 'physics', chapter: 'Thermodynamics' });
    assert.equal(res2.ok, true);
    assert.equal(res2.cards.length, 1);
    assert.equal(res2.cards[0].trap, 'Use Kelvin!');
});

test('Diff & Merge preserves FSRS progress on content update and skips duplicates', () => {
    const existing = [
        {
            id: 'fc-1',
            subject: 'physics',
            chapter: 'Kinematics',
            type: 'basic',
            front: 'Old wording',
            back: '$v = u + at$',
            stability: 12.5,
            difficultyD: 3.1,
            reps: 5,
            lapses: 1,
            lastReviewedAt: '2026-12-10T10:00:00.000Z',
            dueAt: '2026-12-22T10:00:00.000Z',
        },
    ];
    const incoming = parseFlashcardsImport(`
cards:
  - id: fc-1
    front: Updated crisp wording
    back: $v = u + at$
  - id: fc-2
    front: Second equation
    back: $s = ut + \\frac{1}{2}at^2$
`, { subject: 'physics', chapter: 'Kinematics' }).cards;

    const diff = planFlashcardImportDiff(existing, incoming, { subject: 'physics', chapter: 'Kinematics' });
    assert.equal(diff.added.length, 1);
    assert.equal(diff.updated.length, 1);
    assert.equal(diff.unchanged.length, 0);

    const applied = applyFlashcardImport(existing, diff, 'merge');
    assert.equal(applied.addedCount, 1);
    assert.equal(applied.updatedCount, 1);
    const mergedCard = applied.cards.find(c => c.id === 'fc-1');
    assert.equal(mergedCard.front, 'Updated crisp wording');
    assert.equal(mergedCard.stability, 12.5);
    assert.equal(mergedCard.reps, 5);
    assert.equal(mergedCard.dueAt, '2026-12-22T10:00:00.000Z');
});

test('YAML & JSON round-trip export/import preserves all card types', () => {
    const cards = parseFlashcardsImport(`
cards:
  - id: rt-1
    type: cloze
    cloze: "Force $F = {{c1::ma}}$"
  - id: rt-2
    type: check
    checkKind: mcq
    front: Pick SI unit of flux
    options: [Tesla, Weber, Gauss, Henry]
    answer: B
`, { subject: 'physics', chapter: 'Magnetism' }).cards;

    const yamlOut = exportCardsToYaml(cards, { subject: 'physics', chapter: 'Magnetism' });
    const reParsed = parseFlashcardsImport(yamlOut, { subject: 'physics', chapter: 'Magnetism' });
    assert.equal(reParsed.ok, true);
    assert.equal(reParsed.cards.length, 2);
    assert.equal(reParsed.cards[0].cloze, 'Force $F = {{c1::ma}}$');
    assert.equal(reParsed.cards[1].answer, 'B');

    const jsonOut = exportCardsToJson(cards, { subject: 'physics', chapter: 'Magnetism' });
    const reJson = parseFlashcardsImport(jsonOut, { subject: 'physics', chapter: 'Magnetism' });
    assert.equal(reJson.ok, true);
    assert.equal(reJson.cards.length, 2);
});

test('FSRS v2 interval preview, grading, queue builder, and schedule map work accurately', () => {
    const now = new Date('2026-12-16T10:00:00.000Z').getTime();
    const card = { id: 'f-fsrs', subject: 'physics', chapter: 'Optics', type: 'basic', front: 'Snell', back: '$n_1\\sin i = n_2\\sin r$' };

    const st0 = getCardDueState(card, now);
    assert.equal(st0.isNew, true);

    const prev = previewCardIntervals(card, now);
    assert.ok(prev[1].days < prev[2].days && prev[2].days < prev[3].days && prev[3].days < prev[4].days);

    const g1 = gradeFlashcard(card, 3, { responseMs: 3200, confidence: 'high', nowMs: now });
    assert.equal(g1.correct, true);
    assert.equal(card.reps, 1);
    assert.ok(card.stability >= 1);

    // 3 days later it should be due
    const later = now + 3 * 86400000;
    const stLater = getCardDueState(card, later);
    assert.equal(stLater.isDue, true);

    const queue = buildStudyQueue([card], { mode: 'fsrs', subject: 'physics', chapter: 'Optics', nowMs: later });
    assert.equal(queue.length, 1);

    const stats = computeChapterFlashcardStats([card], 'physics', 'Optics', later);
    assert.equal(stats.total, 1);
    assert.equal(stats.due, 1);
    assert.ok(stats.avgRecall > 0 && stats.avgRecall <= 100);

    const sched = buildFlashcardScheduleMap([card], '2026-12-19', later);
    assert.equal(sched.overdueCount, 1);
    assert.equal(sched.dueTodayCount, 1);

    // FSRS-5 multi-rep expansion + telemetry + CNS throttling + sibling interleaving
    const cExp = { id: 'f-exp', subject: 'physics', chapter: 'Optics', type: 'basic', front: 'Q', back: 'A' };
    let t = now;
    for (let i = 0; i < 6; i++) {
        const g = gradeFlashcard(cExp, 3, { nowMs: t });
        t += g.intervalDays * 86400000;
    }
    assert.ok(cExp.stability > 100, `Expected >100d stability after 6 Good reps, got ${cExp.stability}`);
    assert.ok(typeof cExp.historyLogs[cExp.historyLogs.length - 1].rBefore === 'number');

    // Immediate same-day preview still strictly monotonic (Again < Hard < Good < Easy)
    const sameDayPrev = previewCardIntervals(cExp, t - 1000);
    assert.ok(sameDayPrev[1].days < sameDayPrev[2].days && sameDayPrev[2].days < sameDayPrev[3].days && sameDayPrev[3].days < sameDayPrev[4].days);

    // CNS fatigue throttling stops new cards at cnsLoad >= 0.90
    const freshDeck = Array.from({ length: 10 }, (_, i) => ({
        id: 'n' + i, subject: 'physics', chapter: 'Optics', subtopic: i < 5 ? 'A' : 'B', type: 'basic', front: 'Q' + i, back: 'A' + i,
    }));
    const friedQueue = buildStudyQueue(freshDeck, { mode: 'fsrs', subject: 'physics', chapter: 'Optics', newCap: 10, cnsLoad: 0.95, nowMs: now });
    assert.equal(friedQueue.length, 0);
    const freshQueue = buildStudyQueue(freshDeck, { mode: 'fsrs', subject: 'physics', chapter: 'Optics', newCap: 6, cnsLoad: 0.2, nowMs: now });
    assert.equal(freshQueue.length, 6);
    assert.notEqual(freshQueue[0].subtopic, freshQueue[1].subtopic);
});

test('Cloze parser and Quick-Check evaluators handle MCQ, multi-MCQ, TF, numeric, and symbolic', () => {
    const segs = parseClozeSegments('Value is {{c1::9.8::gravity}} and {{c2::$\\pi$}}');
    assert.equal(segs.filter(s => s.kind === 'cloze').length, 2);
    assert.equal(segs[1].hint, 'gravity');
    assert.equal(checkClozeInput('9.8', '9.81'), true);
    assert.equal(checkClozeInput('$\\pi$', '\\pi'), true);

    assert.equal(checkQuickAnswer({ type: 'check', checkKind: 'mcq', answer: 'B' }, 'b').correct, true);
    assert.equal(checkQuickAnswer({ type: 'check', checkKind: 'mcq', answer: ['A', 'C'] }, ['C', 'A']).correct, true);
    assert.equal(checkQuickAnswer({ type: 'check', checkKind: 'true_false', answer: false }, false).correct, true);
    assert.equal(checkQuickAnswer({ type: 'check', checkKind: 'numeric', answer: '0.4', tolerance: 0.01 }, '0.405').correct, true);
    assert.equal(checkQuickAnswer({ type: 'check', checkKind: 'numeric', answer: '0.4', tolerance: 0.01 }, '0.5').correct, false);
});

test('OC YAML schema (chapter object + entries: concept/compare/reaction/test) imports cleanly', () => {
    const ocYaml = `
chapter:
  id: "01_iupac_isomerism"
  title: "IUPAC & Structural Isomerism"
entries:
  - id: iupac_priority_top
    kind: concept
    tier: T1
    subtopic: "Priority & Prefixes"
    prompt: "Top IUPAC priority?"
    answer: "-COOH > -SO3H"
    key_point: "Below -OH: -SH > -NH2"
    mech: "Principal suffix rule"
    tags: [ncert]
  - id: hc_wurtz_corey
    kind: reaction
    name: "Corey-House Synthesis"
    reactant_label: "Et2CuLi + 1-Bromopropane"
    reagent_above: "Dry Ether"
    product_label: "n-Pentane"
    key_point: "Works for unsymmetrical alkanes"
    mech: "Wurtz fails for CH4"
  - id: poc_lassaigne
    kind: test
    test_name: "Lassaigne's Test"
    prompt: "Colors in Lassaigne's extract?"
    answer: "N -> Prussian Blue"
    visual:
      type: test_tubes
      tubes:
        - label: "N"
          color: "#1d4ed8"
          result: "Prussian Blue"
`;
    const res = parseFlashcardsImport(ocYaml, { filename: '01_iupac_isomerism.yaml', subject: 'chemistry', chapter: 'Isomerism' });
    assert.equal(res.ok, true);
    assert.equal(res.cards.length, 3);
    assert.equal(res.warnings.length, 0);
    assert.ok(res.cards.every(c => c.chapter === 'Isomerism' && c.subject === 'chemistry'));
    assert.ok(res.cards[0].back.includes('Below -OH'));
    assert.ok(res.cards[1].front.includes('Corey-House Synthesis') && res.cards[1].back.includes('n-Pentane'));
    assert.equal(res.cards[2].chem.visual.type, 'test_tubes');
});

console.log(`\nAll ${passed} flashcards-core smoke tests passed!`);
