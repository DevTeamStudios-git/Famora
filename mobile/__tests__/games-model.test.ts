import {
  gameClockOffset,
  gameSecondsRemaining,
  isValidGameCode,
  normalizeGameCode,
  validateGameQuestion,
} from '../src/model';

describe('Quizora mobile game model', () => {
  it('normalizes and validates six-character join codes', () => {
    expect(normalizeGameCode('ab-23 4c')).toBe('AB234C');
    expect(isValidGameCode('ab-23 4c')).toBe(true);
    expect(isValidGameCode('ABC')).toBe(false);
    // The server never uses 0, 1, O, I or L.
    expect(isValidGameCode('AB10LC')).toBe(false);
    expect(isValidGameCode('ABCDEFG')).toBe(false);
  });

  it('calculates a countdown using the server clock offset', () => {
    const now = Date.parse('2026-12-19T20:00:00.000Z');
    const offset = gameClockOffset('2026-12-19T20:00:05.000Z', now);
    expect(offset).toBe(5000);
    expect(gameSecondsRemaining('2026-12-19T20:00:15.000Z', offset, now)).toBe(
      10,
    );
    expect(gameSecondsRemaining(null, offset, now)).toBeNull();
  });

  it('mirrors question validation for mobile UX', () => {
    expect(
      validateGameQuestion({
        type: 'SINGLE_CHOICE',
        prompt: '  ',
        options: [
          { text: 'A', isCorrect: true },
          { text: 'B', isCorrect: false },
        ],
      }),
    ).toBe('Question 1 needs question text.');
    expect(
      validateGameQuestion({
        type: 'SINGLE_CHOICE',
        prompt: 'Pick one',
        options: [
          { text: 'A', isCorrect: true },
          { text: 'B', isCorrect: false },
        ],
      }),
    ).toBeNull();
    expect(
      validateGameQuestion({
        type: 'MULTIPLE_SELECT',
        prompt: 'Pick all',
        options: [
          { text: 'A', isCorrect: false },
          { text: 'B', isCorrect: false },
        ],
      }),
    ).toBe('Question 1 needs at least one correct answer.');
    expect(
      validateGameQuestion(
        {
          type: 'TRUE_FALSE',
          prompt: 'Sky is blue',
          options: [
            { text: 'True', isCorrect: true },
            { text: 'True ', isCorrect: false },
          ],
        },
        3,
      ),
    ).toBe('Question 3 has two identical answers.');
    expect(
      validateGameQuestion({
        type: 'SINGLE_CHOICE',
        prompt: 'Only one',
        options: [{ text: 'A', isCorrect: true }],
      }),
    ).toBe('Question 1 needs at least 2 answers.');
  });
});
