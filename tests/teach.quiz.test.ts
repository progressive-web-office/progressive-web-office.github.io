import { describe, expect, it } from 'vitest';
import { amcLatex, giftText, moodleXml, quizQuestions } from '../src/teach/quiz';
import type { Block, Paragraph, RichDocument, Run } from '../src/document/model';
import { confirmMoodlePreview, moodlePreview } from '../src/teach/quiz-preview';

const p = (runs: Run[] | string, extra: Partial<Paragraph> = {}): Paragraph => ({ type: 'paragraph', style: 'normal', runs: typeof runs === 'string' ? [{ text: runs }] : runs, ...extra });
const box = (checked: boolean): Run => ({ input: 'checkbox', name: 'c', checked }) as Run;
const item = (checked: boolean, text: string): Paragraph => p([box(checked), { text: ` ${text}` }], { list: { ordered: false, level: 0 } });
const doc = (...blocks: Block[]): RichDocument => ({ blocks, meta: {}, resources: new Map() }) as unknown as RichDocument;

const sample = doc(
  p('Geography', { style: 'h1' }),
  p('Which city is the capital of France?'),
  item(false, 'Lyon'),
  item(true, 'Paris'),
  item(false, 'Marseille'),
  p('Which are rivers of France?'),
  item(true, 'The Loire'),
  item(true, 'The Seine'),
  item(false, 'The Danube'),
  p('Maths', { style: 'h1' }),
  p([{ text: 'Compute ' }, { math: '6 \\times 7' } as Run, { text: ': ' }, { input: 'text', name: 'a', value: '42' } as Run]),
  p([{ text: 'The longest river of Europe is the ' }, { input: 'text', name: 'b', value: 'Volga' } as Run, { text: '.' }]),
  p([{ text: 'A prime number: ' }, { input: 'dropdown', name: 'd', options: ['4', '7', '9'], value: '7' } as Run]),
  p('Just some text, not a question.'),
  item(false, 'a list with no right answer is not a question'),
);

describe('TEACH-003 quiz export', () => {
  it('finds the questions written with form fields', () => {
    const qs = quizQuestions(sample);
    expect(qs.map((q) => [q.kind, q.category, q.text])).toEqual([
      ['choice', 'Geography', 'Which city is the capital of France?'],
      ['choice', 'Geography', 'Which are rivers of France?'],
      ['short', 'Maths', 'Compute \\(6 \\times 7\\): _____'],
      ['short', 'Maths', 'The longest river of Europe is the _____.'],
      ['choice', 'Maths', 'A prime number: _____'],
    ]);
    expect(qs[0]).toMatchObject({ answers: [{ text: 'Lyon', right: false }, { text: 'Paris', right: true }, { text: 'Marseille', right: false }] });
    expect(qs[2]).toMatchObject({ answer: '42', numeric: true });
    expect(qs[3]).toMatchObject({ answer: 'Volga', numeric: false });
  });

  it('writes Moodle XML with categories and grades Moodle accepts', () => {
    const out = moodleXml(quizQuestions(sample), 'Test');
    expect(out).toContain('<text>$course$/Test/Geography</text>');
    expect(out).toContain('<single>true</single>');
    expect(out).toMatch(/<answer fraction="100" format="html"><text><!\[CDATA\[Paris\]\]><\/text><\/answer>/);
    // Two right answers of three: 50 each, the wrong one -100.
    expect(out).toMatch(/fraction="50" format="html"><text><!\[CDATA\[The Loire/);
    expect(out).toMatch(/fraction="-100" format="html"><text><!\[CDATA\[The Danube/);
    expect(out).toContain('<question type="numerical">');
    expect(out).toContain('<question type="shortanswer">');
    expect(new DOMParser().parseFromString(out, 'application/xml').querySelector('parsererror')).toBeNull();
  });

  it('TEACH-003 preserves the Moodle pilot categories, fractions and decimal answer', () => {
    const pilot = doc(
      p('Géométrie', { style: 'h1' }),
      p('Combien de côtés possède un triangle ?'),
      item(true, 'Trois'), item(false, 'Quatre'), item(false, 'Cinq'),
      p('Quels polygones ont quatre côtés ?'),
      item(true, 'Carré'), item(true, 'Rectangle'), item(false, 'Triangle'), item(false, 'Pentagone'),
      p('Mesures', { style: 'h1' }),
      p([{ text: 'Quel est le symbole du mètre ? ' }, { input: 'text', name: 'symbole', value: 'm' } as Run]),
      p([{ text: 'Calculer ' }, { math: '\\frac{5}{2}' } as Run, { text: ' : ' }, { input: 'text', name: 'mesure', value: '2,5' } as Run]),
    );
    const xml = new DOMParser().parseFromString(moodleXml(quizQuestions(pilot), 'PWO pilote'), 'application/xml');
    expect(xml.querySelector('parsererror')).toBeNull();
    const entries = Array.from(xml.querySelectorAll('quiz > question'));
    expect(entries.map((entry) => entry.getAttribute('type'))).toEqual(['category', 'multichoice', 'multichoice', 'category', 'shortanswer', 'numerical']);
    expect(entries[0]!.querySelector('category > text')?.textContent).toBe('$course$/PWO pilote/Géométrie');
    expect(entries[3]!.querySelector('category > text')?.textContent).toBe('$course$/PWO pilote/Mesures');
    expect(Array.from(entries[2]!.querySelectorAll('answer'), (answer) => [answer.querySelector('text')?.textContent, answer.getAttribute('fraction')])).toEqual([
      ['Carré', '50'], ['Rectangle', '50'], ['Triangle', '-50'], ['Pentagone', '-50'],
    ]);
    expect(entries[4]!.querySelector('usecase')?.textContent).toBe('0');
    expect(entries[5]!.querySelector('questiontext > text')?.textContent).toContain('\\(\\frac{5}{2}\\)');
    expect(entries[5]!.querySelector('answer > text')?.textContent).toBe('2.5');
    expect(entries[5]!.querySelector('answer > tolerance')?.textContent).toBe('0');
  });

  it('TEACH-007 previews the actual Moodle XML answers and grading as text', () => {
    const questions = quizQuestions(sample);
    const preview = moodlePreview(moodleXml(questions, 'Test'));
    expect(preview.textContent).toContain('$course$/Test/Geography');
    expect(preview.textContent).toContain('The Loire');
    expect(preview.textContent).toContain('50%');
    expect(preview.textContent).toContain('-100%');
    expect(preview.textContent).toContain('42');
    expect(preview.textContent).toContain('Volga');
    expect(preview.querySelectorAll('.quiz-preview-question')).toHaveLength(5);
  });

  it('TEACH-007 shows line breaks and literal markup as the teacher wrote them', () => {
    const preview = moodlePreview(moodleXml([
      { kind: 'choice', category: 'A & B', text: '1 < 2 & 3 > 2\nPick <br>', answers: [
        { text: '<img src="example"> &amp;', right: true }, { text: 'A & B', right: false },
      ] },
      { kind: 'short', category: 'A & B', text: 'Literal text', answer: '&lt;<br>', numeric: false },
    ]));
    expect(preview.querySelector('p')?.textContent).toBe('1 < 2 & 3 > 2\nPick <br>');
    expect(Array.from(preview.querySelectorAll('li'), (item) => item.textContent)).toEqual([
      '<img src="example"> &amp; (100%)', 'A & B (0%)', '&lt;<br> (100%)',
    ]);
    expect(preview.querySelector('img, br')).toBeNull();
  });

  it('TEACH-007 lets the teacher cancel the Moodle export', async () => {
    const host = document.createElement('div');
    const result = confirmMoodlePreview(host, moodleXml(quizQuestions(sample), 'Test'));
    const dialog = host.querySelector('dialog')!;
    dialog.close = () => {};
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(await result).toBe(false);
    expect(host.querySelector('dialog')).toBeNull();
  });

  it('writes GIFT, escaping its special characters', () => {
    const out = giftText(quizQuestions(sample));
    expect(out).toContain('$CATEGORY: Geography');
    expect(out).toMatch(/\{\n {2}~Lyon\n {2}=Paris\n {2}~Marseille\n\}/);
    expect(out).toContain('~%50%The Loire');
    expect(out).toContain('{#42}');
    expect(out).toContain('{=Volga}');
    expect(giftText([{ kind: 'short', category: '', text: 'a = b {c}?', answer: 'x~y', numeric: false }])).toContain('a \\= b \\{c\\}? {=x\\~y}');
  });

  it('writes an AMC source with the choice questions', () => {
    const out = amcLatex(quizQuestions(sample), { title: 'Test 1', copies: 30, lang: 'fr' });
    expect(out).toContain('\\usepackage[francais]{automultiplechoice}');
    expect(out).toContain('\\begin{question}{q1}');
    expect(out).toContain('\\begin{questionmult}{q2}');
    expect(out).toContain('\\correctchoice{Paris}');
    expect(out).toContain('\\onecopy{30}{');
    expect(out).toContain('\\insertgroup{Geography}');
    expect(out).not.toContain('Volga');
  });
});
