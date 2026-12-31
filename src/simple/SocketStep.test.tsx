import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { MiniCard, type MiniLine } from './MiniCard.tsx';
import { SocketStep } from './SocketStep.tsx';

const speed: MiniLine = { t: '(20–24)% increased Attack Speed', k: 'want', side: 'suffix', tier: 1 };
const staff = 'Striking Quarterstaff';

describe('sockets on a step card', () => {
  it('draws a socketed rune with the game\'s socket picture on the item, and a line naming it with its effect', () => {
    const { container } = render(<MiniCard rarity="rare" base={staff} art="https://example.test/staff.png" lines={[speed]}
      sockets={[{ name: 'Serle’s Triumph', state: 'in' }]} />);
    const pics = [...container.querySelectorAll('svg.mc-socketed image')].map((i) => i.getAttribute('href'));
    expect(pics).toEqual(['https://example.test/staff.png', '/sockets/WarpedRuneSocketFilledSpecial.png']);
    expect(container.querySelector('.mc-sock-in')).toHaveTextContent('Serle’s Triumph socketed');
    expect(container.querySelector('.mc-rune-effect')).toHaveTextContent('+1 Suffix Modifier allowed');
  });

  it('draws a rune a later step sockets as a faint empty socket, says which part, and claims no effect yet', () => {
    const { container } = render(<MiniCard rarity="rare" base={staff} art="https://example.test/staff.png" lines={[speed]}
      sockets={[{ name: 'Serle’s Triumph', state: 'later', step: 3 }]} />);
    expect(container.querySelector('svg.mc-socketed image[href="/sockets/Empty.png"]')).toHaveAttribute('opacity', '0.45');
    expect(container.querySelector('.mc-sock-later')).toHaveTextContent('Serle’s Triumph goes in at part 3');
    expect(container.querySelector('.mc-rune-effect')).toBeNull();
  });

  it('keeps the plain picture when the item has no sockets', () => {
    const { container } = render(<MiniCard rarity="rare" base={staff} art="https://example.test/staff.png" lines={[speed]} />);
    expect(container.querySelector('img.mc-art')).not.toBeNull();
    expect(container.querySelector('svg.mc-socketed')).toBeNull();
  });
});

describe('the "socket the rune" card', () => {
  it('shows the item with an empty socket, the rune, and the item after it, always, with its fourth suffix slot', () => {
    const { container, getByText } = render(<SocketStep rune="Serle’s Triumph" base={staff} art="https://example.test/staff.png"
      level={82} lines={[speed, speed, speed]} capsBefore={{ prefixes: 3, suffixes: 3 }} capsAfter={{ prefixes: 3, suffixes: 4 }} step={3} />);
    const [before, after] = [...container.querySelectorAll('.mc')];
    expect(before!.querySelector('.mc-sock-empty')).not.toBeNull();
    expect(before).toHaveTextContent('Suffixes 3 of 3');
    expect(after!.querySelector('.mc-sock-in.mc-sock-new')).toHaveTextContent('Serle’s Triumph socketed');
    expect(after).toHaveTextContent('Suffixes 3 of 4');
    expect(container.querySelector('.fl-pct')).toHaveTextContent('100%');
    expect(getByText(/Artificer’s Orb adds one/)).toBeInTheDocument();
  });
});
