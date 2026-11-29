import { expect, it } from 'vitest';
import { TipHistory, voiceTip } from './featureTips';

it('introduces new live features before older suggestions across restarts', () => {
  let saved = '';
  const storage = { getItem: () => saved, setItem: (_key: string, value: string) => { saved = value; } };
  const tips = (...ids: string[]) => ids.map(id => ({ id, instruction: id }));
  const deck = new TipHistory(storage);
  expect(deck.next(tips('a', 'b', 'removed'))?.id).toBe('a');
  const restarted = new TipHistory(storage);
  expect(restarted.next(tips('a', 'b', 'new'))?.id).toBe('new');
  expect(restarted.next(tips('a', 'b', 'new'))?.id).toBe('b');
  expect(restarted.next(tips('a', 'b', 'new'))).toBeUndefined();
  expect(saved).not.toContain('removed');
});

it('uses six complete lines for a guide and the default voice for custom pets', () => {
  const tip = { id: 'peek:wheel', instruction: '마우스 휠을 굴려' };
  const speakers = ['basic-memoring', 'mono-cat', 'block-dino', 'pastel-octopus', 'vintage-teddy', 'coral-otter'];
  const lines = speakers.map(speaker => voiceTip(speaker, tip));
  expect(new Set(lines).size).toBe(6);
  for (const line of lines) expect(line).toMatch(/휠/);
  expect(voiceTip('custom', tip)).toBe(lines[0]);
});
