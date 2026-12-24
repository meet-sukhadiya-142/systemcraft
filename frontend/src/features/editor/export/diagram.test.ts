import { describe, expect, it } from 'vitest';
import { frameFor, imageFileName } from './diagram';

// EDT-10: the image frame fits every node (including off-screen ones) plus padding and the legend.

describe('frameFor', () => {
  it('moves the graph bounds into the frame with padding and room for the legend', () => {
    const frame = frameFor({ x: -200, y: 100, width: 1000, height: 400 });
    expect(frame.scale).toBe(1);
    expect(frame.width).toBe(1096);
    expect(frame.height).toBe(400 + 96 + 44);
    expect(frame.transform).toBe('translate(248px, -52px) scale(1)');
    expect(frame.legend).toEqual({ x: -200, y: 524, width: 1000 });
  });

  it('scales a very large graph down to at most 4,096 px on its longest side', () => {
    const frame = frameFor({ x: 0, y: 0, width: 10_000, height: 2_000 });
    expect(Math.max(frame.width, frame.height)).toBeLessThanOrEqual(4096);
    expect(frame.scale).toBeLessThan(1);
  });

  it('names files after the project', () => {
    expect(imageFileName('Checkout API (copy)', 'png')).toBe('checkout-api-copy.png');
    expect(imageFileName('!!!', 'pdf')).toBe('architecture.pdf');
  });
});
