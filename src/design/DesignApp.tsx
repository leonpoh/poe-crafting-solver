// The design reference (design.html): every look on the site, drawn by the site's OWN components and stylesheets with
// made-up example items, never redrawn by hand. A mockup for a new feature starts from what this page shows and reuses
// its class names (docs/DESIGN-REFERENCE.md); a change to a component shows up here by itself.
import { CostRows, PartCosts } from '../simple/PartCosts.tsx';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { EngineMarkovResult, EnginePolicyEdge, EnginePolicyNode } from '../lib/engineTypes.ts';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { listDesecrated, listMods, loadEngine } from '../lib/engine.ts';
import { ItemCard, type CardItem } from '../simple/ItemCard.tsx';
import { MiniCard, type MiniLine } from '../simple/MiniCard.tsx';
import { QualityBox } from '../simple/QualityStep.tsx';
import { FinishCard } from '../simple/QualityCards.tsx';
import { qualityPlan, qualitySource } from '../lib/qualityPlan.ts';
import { LevelLadder } from '../simple/LevelLadder.tsx';
import { LibraryCard } from '../simple/LibraryCard.tsx';
import { SiteNav } from '../simple/SiteNav.tsx';
import { DiscordBanner } from '../simple/DiscordBanner.tsx';
import { ProfitOnDiscord } from '../simple/ProfitOnDiscord.tsx';
import { ShareProfit } from '../simple/ShareProfit.tsx';
import { SourceCredit } from '../simple/SourceCredit.tsx';
import { ReportBug } from '../simple/ReportBug.tsx';
import { HeldSteps } from '../simple/HeldPlan.tsx';
import { clock } from '../simple/doneSound.ts';
import { levelsOf, walkthrough, LADDER_CARDS } from '../simple/words.ts';
import { GRADES, RECIPES, recipeView, type GradeRecord } from '../simple/recipes.ts';
import { pickEntry, NO_FILTERS, type Entry } from '../simple/libraryBrowse.ts';
import { baseArtUrl, currencyArtUrl } from '../simple/art.ts';
import { formatCost } from '../lib/currency.ts';
import { OTHER_TOKENS, TOKEN_GROUPS } from './tokens.ts';
import { LikelyResult } from '../simple/LikelyResult.tsx';
import type { Finishes } from '../lib/finishes.ts';
import SellPicks from '../simple/SellPicks.tsx';
import { AvoidMods, OkayCheck } from '../simple/AvoidMods.tsx';
import { avoidView, NEW_AVOID, type AvoidList } from '../simple/avoidMods.ts';
import { FillPrice, boxText } from '../simple/FillPrice.tsx';
import { turned, TwoWaysNote, type OpenLine } from '../simple/TwoWaysNote.tsx';
import { StartPicker } from '../simple/StartPicker.tsx';
import { NO_PICK, type StartPick } from '../simple/startPick.ts';
import { OldBasePrice, SocketChoice } from '../simple/SocketChoice.tsx';
import { PriceFieldBox } from '../simple/PriceFieldBox.tsx';
import { inDivine, type PriceField } from '../simple/priceField.ts';
import { tradeUrl } from '../lib/tradeLink.ts';
import { BuyButton, BuyOffers, BuyPanel, BuyProvider } from '../simple/BuyInstead.tsx';
import { FindBases, type BaseRow } from '../simple/FindBases.tsx';
import { StartChoice } from '../simple/StartChoice.tsx';
import { shapesOf, type TypedPrice } from '../simple/boughtBases.ts';
import { StepZeroWays, type ZeroPrices } from '../simple/StepZeroWays.tsx';
import type { BoughtWay } from '../simple/stepZeroWays.ts';
import type { BaseResult } from '../simple/compareBases.ts';

/** The price add-on's part, played by this page: it says it is there and answers every search with made-up listings. */
function useStandInAddOn(): void {
  useEffect(() => {
    const say = (d: object): void => window.postMessage({ source: 'poecs-helper', ...d }, window.location.origin);
    const hear = (e: MessageEvent): void => {
      const d = e.data as { source?: string; type?: string; id?: string } | null;
      if (e.source !== window || d?.source !== 'poecs-page') return;
      if (d.type === 'hello') say({ type: 'ready', version: 'design' });
      if (d.type === 'check') say({ type: 'result', id: d.id, ok: true, total: 5, listings: [1, 1, 2, 2, 3].map((amount) => ({ amount, currency: 'exalted' })) });
    };
    window.addEventListener('message', hear);
    say({ type: 'ready', version: 'design' });
    return () => window.removeEventListener('message', hear);
  }, []);
}

const FILL_URL = tradeUrl({ league: 'Standard', baseName: 'Gold Amulet', stats: [] });
function PriceFieldDemo() {
  const [good, setGood] = useState<PriceField>(() => inDivine('1'));
  const [bad, setBad] = useState<PriceField>(() => inDivine('20 ex'));
  return (
    <div className="s-flow"><div className="s-row">
      <PriceFieldBox label="A new base costs" unitLabel="Currency of the base price" placeholder="0" value={good} rates={{ divine: 400 }} onChange={setGood} />
      <PriceFieldBox label="My budget (optional)" unitLabel="Currency of the budget" placeholder="0" value={bad} rates={{ divine: 400 }} onChange={setBad} />
    </div></div>
  );
}
function SocketsDemo() {
  const [extra, setExtra] = useState(true);
  return (
    <div className="s-flow"><div className="s-card">
      <SocketChoice usual={2} orb extra={extra} onPick={setExtra} />
      <ItemCard item={{ rarity: 'normal', base: 'Greatsword', art: baseArtUrl('Greatsword'), lines: [], ...(extra ? { sockets: 3 } : {}) }} />
      {extra && <OldBasePrice usual={2} extra />}
    </div></div>
  );
}
function StartPickerDemo() {
  const [data, setData] = useState<PatchData | null>(null);
  useEffect(() => { loadEngine().then(({ data: d }) => setData(d), () => undefined); }, []);
  const [pick, setPick] = useState<StartPick>({ ...NO_PICK, rare: true, mods: [{ modId: 'TwoHand_Swords/LocalPhysicalDamagePercent', tierDisplay: 1, fractured: true }] });
  return data && (
    <div className="s-flow"><div className="s-card">
      <StartPicker data={data} baseId="TwoHand_Swords" level={82} runes={[]} pick={pick} left={[]} isWanted={() => true} onPick={setPick} />
    </div></div>
  );
}
const TWO_WAYS: OpenLine = {
  lines: ['36% increased Energy Shield'],
  took: [{ modId: 'Helmets_int/LocalIncreasedEnergyShieldAndMana', tierDisplay: 2 }], other: [{ modId: 'Helmets_int/LocalIncreasedEnergyShieldAndLife', tierDisplay: 2 }],
};
const TWO_NAMES: Readonly<Record<string, string>> = {
  [TWO_WAYS.took[0]!.modId]: 'X% increased Energy Shield and +X to maximum Mana', [TWO_WAYS.other[0]!.modId]: 'X% increased Energy Shield and +X to maximum Life',
};
function TwoWaysDemo() {
  const [open, setOpen] = useState(TWO_WAYS);
  return <div className="s-card"><TwoWaysNote sideOf={() => 'prefix'} open={open} nameOf={(id) => TWO_NAMES[id] ?? id} onUse={() => setOpen(turned(open))} /></div>;
}
function FillDemo() {
  useStandInAddOn();
  const [price, setPrice] = useState('1');
  return (
    <div className="s-prices">
      <label>A new base costs <input type="text" value={price} onChange={(e) => setPrice(e.target.value)} /> ex</label>{' '}
      <FillPrice url={FILL_URL} rates={{ divine: 400 }} text={price}
        onFill={(p) => { const x = p == null ? price : boxText(p); setPrice(x); return x; }}>
        <a href={FILL_URL} target="_blank" rel="noopener noreferrer">Check on trade ↗</a>
      </FillPrice>
    </div>
  );
}

/** A currency's picture, as the planner draws one beside a move. */
function Icons({ names, size = 22 }: { names: readonly string[]; size?: number }) {
  const shown = names.map((n) => ({ n, src: currencyArtUrl(n) })).filter((x) => x.src);
  if (shown.length === 0) return null;
  return (
    <span className="s-icons" aria-hidden="true">
      {shown.map((x) => <img key={x.n} src={x.src} alt="" title={x.n} width={size} height={size} />)}
    </span>
  );
}

function Section({ id, title, source, children }: { id: string; title: string; source: string; children: ReactNode }) {
  return (
    <section className="dr-section" id={id} aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>{title}</h2>
      <p className="dr-source">Drawn by <code>{source}</code></p>
      {children}
    </section>
  );
}

/** A token's value as the live stylesheet sets it (the stylesheets load before the page's script runs). */
function tokenValues(): Record<string, string> {
  const css = getComputedStyle(document.documentElement);
  return Object.fromEntries(TOKEN_GROUPS.flatMap((g) => g.tokens).map((t) => [t.name, css.getPropertyValue(t.name).trim()]));
}

// ── Example items ─────────────────────────────────────────────────────────────────────────────────────────────────
const SHOES = 'Bladed Shoes';
const shoeArt = baseArtUrl(SHOES);
const WHITE: CardItem = { rarity: 'normal', base: SHOES, lines: [], ...(shoeArt ? { art: shoeArt } : {}),
  slots: { prefixes: 0, maxPrefixes: 3, suffixes: 0, maxSuffixes: 3 } };
const MAGIC: CardItem = { rarity: 'magic', base: SHOES, ...(shoeArt ? { art: shoeArt } : {}),
  lines: [{ lines: ['35% increased Movement Speed'], side: 'prefix', tier: 1 }],
  slots: { prefixes: 1, maxPrefixes: 1, suffixes: 0, maxSuffixes: 1 } };
const GOAL: CardItem = { goal: true, rarity: 'rare', name: 'Storm Stride', base: SHOES, ...(shoeArt ? { art: shoeArt } : {}),
  lines: [
    { lines: ['35% increased Movement Speed'], side: 'prefix', tier: 1, fractured: true },
    { lines: ['+(150-174) to maximum Life'], side: 'prefix', tier: 1 },
    { lines: ['+(41-45)% to Fire Resistance'], side: 'suffix', tier: 1 },
    { lines: ['+(41-45)% to Cold Resistance'], side: 'suffix', tier: 2, note: 'or better' },
    { lines: ['+(16-20)% to Chaos Resistance'], side: 'suffix', tier: 1, desecrated: true },
  ],
  slots: { prefixes: 2, maxPrefixes: 3, suffixes: 3, maxSuffixes: 3 } };

// A goal with two "any N of" groups (the craft form's "Group ticked"): each group drawn as one framed block.
const AMULET = 'Gold Amulet';
const amuletArt = baseArtUrl(AMULET);
const g = (key: number, need: number, count: number) => ({ group: { key, need, count } });
const GROUPED: CardItem = { goal: true, rarity: 'rare', name: 'Your target', base: AMULET, ...(amuletArt ? { art: amuletArt } : {}),
  properties: ['Item level 82'],
  lines: [
    { lines: ['+(100–119) to maximum Life'], side: 'prefix', tier: 3, note: 'or better', ...g(1, 1, 3) },
    { lines: ['+(43–46) to Spirit'], side: 'prefix', tier: 2, note: 'or better' },
    { lines: ['+(71–79) to maximum Energy Shield'], side: 'prefix', tier: 2, note: 'or better', ...g(1, 1, 3) },
    { lines: ['(39–44)% increased maximum Energy Shield'], side: 'prefix', tier: 2, note: 'or better', ...g(1, 1, 3) },
    { lines: ['+3 to Level of all Melee Skills'], side: 'suffix', tier: 1, ...g(2, 1, 3) },
    { lines: ['+(26–30)% to Fire Resistance'], side: 'suffix', tier: 4, note: 'or better', ...g(3, 2, 5) },
    { lines: ['+(26–30)% to Cold Resistance'], side: 'suffix', tier: 4, note: 'or better', ...g(3, 2, 5) },
    { lines: ['+(26–30)% to Lightning Resistance'], side: 'suffix', tier: 4, note: 'or better', ...g(3, 2, 5) },
    { lines: ['+3 to Level of all Projectile Skills'], side: 'suffix', tier: 1, ...g(2, 1, 3) },
    { lines: ['+3 to Level of all Spell Skills'], side: 'suffix', tier: 1, ...g(2, 1, 3) },
    { lines: ['(15–18)% increased Rarity of Items found'], side: 'suffix', tier: 1, ...g(3, 2, 5) },
    { lines: ['+(12–15)% to Chaos Resistance'], side: 'suffix', tier: 4, note: 'or better', ...g(3, 2, 5) },
  ],
  slots: { prefixes: 2, maxPrefixes: 3, suffixes: 3, maxSuffixes: 3 } };

const QUALITY = qualityPlan(qualitySource('Boots', [], {}), { want: 20, baseLimit: 20, limit: 20, level: 82, omen: false }, { scrap: 3 });
const exWords = (x: number): string => `${Math.round(x)} ex`;
const MINI: readonly MiniLine[] = [
  { t: '35% increased Movement Speed', k: 'want', side: 'prefix', tier: 1, fractured: true },
  { t: '+# to maximum Life', k: 'want', side: 'prefix', tier: 1 },
  { t: 'Junk suffix', k: 'junk', side: 'suffix' },
  { t: '+#% to Chaos Resistance', k: 'want', side: 'suffix', tier: 1, desecrated: true },
  { t: '+#% to Fire Resistance', k: 'want', side: 'suffix', tier: 1, added: true },
  { t: 'Junk prefix', k: 'junk', side: 'prefix', removed: true },
];

// A white base aiming for Movement Speed: a Transmute that may land junk, an Augment, then a Regal. The same shape the
// step card tests draw (LevelLadder.test.tsx).
const node = (key: string, o: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'magic',
  isStart: false, isGoal: false, depth: 0, visitRate: 1, expectedCost: 1, ...o,
});
const edge = (from: string, to: string, prob: number): EnginePolicyEdge => ({ from, to, prob, action: 'x', regress: false });
const speed = { text: '#% increased Movement Speed', tier: 1, type: 'prefix' } as never;
const NODES = [
  node('S', { isStart: true, rarity: 'normal', action: 'Orb of Transmutation', actionCost: 1 }),
  node('A', { junkSuffixes: 1, action: 'Orb of Augmentation', actionCost: 1 }),
  node('B', { junkSuffixes: 1, junkPrefixes: 1, action: 'Regal Orb', actionCost: 1 }),
  node('G', { isGoal: true, rarity: 'rare', present: [speed] }),
];
const EDGES = [edge('S', 'A', 0.7), edge('S', 'G', 0.3), edge('A', 'B', 0.6), edge('A', 'G', 0.4), edge('B', 'G', 0.5), edge('B', 'S', 0.5)];
const M = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: NODES, edges: EDGES } as unknown as EngineMarkovResult;

function StepCard() {
  return (
    <div className="s-results">
      <LevelLadder levels={levelsOf(M)} steps={walkthrough(M, (n) => n.key, LADDER_CARDS)} goal={NODES[3]}
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: SHOES, ...(shoeArt ? { art: shoeArt } : {}), itemLevel: 82, wanted: () => ['35% increased Movement Speed'] }}
        icons={(label) => <Icons names={['Orb of Transmutation', 'Orb of Augmentation', 'Regal Orb'].filter((n) => label.includes(n))} />}
        money={(x) => formatCost(x)} estimate={false} />
    </div>
  );
}


// "Or skip the start" and "Buy this item instead": the boots craft above, with a Magic item worth buying whose next move
// lands 1 time in 4 and ruins it otherwise (made-up costs, BuyInstead.tsx).
const BUY_MOD = { text: '#% increased Movement Speed', tier: 2, type: 'prefix' as const };
const BUY_NODES = [
  node('S', { isStart: true, rarity: 'normal', expectedCost: 352 }),
  node('A', { present: [BUY_MOD], junkSuffixes: 1, expectedCost: 269.75, action: 'Orb of Augmentation', actionCost: 5 }),
  node('G', { isGoal: true, rarity: 'rare', present: [BUY_MOD] }),
];
const BUY_PLAN = {
  applicable: true, feasible: true, expectedCost: 352, bound: 'exact', nodes: BUY_NODES, edges: [],
  routes: {
    keys: ['S', 'A', 'X', 'G'], value: Float64Array.from([352, 269.75, 353, 0]), act: Int32Array.from([0, 0, 1, -1]), actions: [{ currency: 'augment' }, { currency: 'restart', cost: 1 }],
    goal: Uint8Array.from([0, 0, 0, 1]), outStart: Int32Array.from([0, 1, 3, 4, 4]), outTo: Int32Array.from([1, 3, 2, 0]), outProb: Float64Array.from([1, 0.25, 0.75, 1]), restartIdx: 0,
  },
} as unknown as EngineMarkovResult;

function BuyDemo() {
  const [data, setData] = useState<PatchData | null>(null);
  useEffect(() => { loadEngine().then(({ data: d }) => setData(d), () => undefined); }, []);
  if (!data) return <p className="s-muted">Loading the game data…</p>;
  return (
    <BuyProvider plan="both" stages={[{ result: { markov: BUY_PLAN }, spec: {} }]} first={1} finish={0} owned={false} data={data} baseId="Boots_dex_int"
      targets={[{ modId: 'Boots_dex_int/MovementVelocity', tierDisplay: 2 }]} caps={{ prefixes: 3, suffixes: 3 }} level={82} shown={SHOES}
      league="Standard" look={{ base: SHOES, ...(shoeArt ? { art: shoeArt } : {}), itemLevel: 82, wanted: () => ['30% increased Movement Speed'] }}
      money={(x) => formatCost(x)} divine={undefined} unit="exalt" onGo={() => undefined}>
      <div className="s-card s-total s-headline"><div><p className="s-headline-label">This craft costs</p><p className="s-headline-cost">about <b>353 ex</b></p><BuyOffers /></div></div>
      <ol className="fl"><li className="fl-step"><div className="fl-from"><MiniCard rarity="magic" base={SHOES} lines={[{ t: '30% increased Movement Speed', k: 'want', side: 'prefix', tier: 2 }, { t: 'Junk suffix', k: 'junk', side: 'suffix' }]} {...(shoeArt ? { art: shoeArt } : {})} level={82} caps={{ prefixes: 3, suffixes: 3 }} /><BuyButton stage={0} nodeKeys={['A']} /></div>
        <BuyPanel stage={0} nodeKeys={['A']} always /></li></ol>
    </BuyProvider>
  );
}

// "Start from a bought base?": the same boots, with made-up roll costs and a made-up answer once "Compare" is pressed.
const BASE_ROWS: readonly BaseRow[] = [
  { modId: 'Boots_dex_int/MovementVelocity', tierDisplay: 2, text: '30% increased Movement Speed', side: 'prefix', tier: 2, orBetter: true, kinds: ['plain', 'fractured'] },
  { modId: 'Boots_dex_int/FireResistance', tierDisplay: 2, text: '+(36–40)% to Fire Resistance', side: 'suffix', tier: 2, orBetter: true, kinds: ['plain', 'fractured'] },
];

function BasesDemo() {
  const [data, setData] = useState<PatchData | null>(null);
  useEffect(() => { loadEngine().then(({ data: d }) => setData(d), () => undefined); }, []);
  if (!data) return <p className="s-muted">Loading the game data…</p>;
  return (
    <FindBases<null> rows={BASE_ROWS} data={data} baseId="Boots_dex_int" level={82} shown={SHOES} league="Standard" caps={{ prefixes: 3, suffixes: 3 }}
      look={{ base: SHOES, ...(shoeArt ? { art: shoeArt } : {}), itemLevel: 82, wanted: () => ['30% increased Movement Speed'] }}
      rates={{ divine: 400, chaos: 10 }} money={(x) => formatCost(x)} white={353} roll={(r) => Promise.resolve(r.side === 'prefix' ? 299 : 85)} using={null} onUse={() => undefined}
      compare={(bases, update) => {
        update(bases.flatMap((base): BaseResult<null>[] => (base.kind === 'fractured'
          ? [{ base, shape: 'already', way: 'already', first: base.price, state: 'done', cost: base.price + 160, plan: null }]
          : [{ base, shape: 'whole', way: 'none', first: base.price, state: 'done', cost: base.price + 54, plan: null },
            { base, shape: 'first', way: 'first', first: base.price, state: 'done', cost: 4 * base.price + 260, plan: null }])), 1);
        return Promise.resolve();
      }} />
  );
}

// "Which base should you start with?": the same boots, with made-up worths and answers.
const START_ROWS: readonly BaseRow[] = BASE_ROWS.map((r) => ({ ...r, kinds: ['plain', 'rare', 'fractured'] }));
const START_COST = { keep: 90, first: 260, firstWhole: 240, already: 160, whole: 200 } as const;

function StartDemo() {
  const [data, setData] = useState<PatchData | null>(null);
  const [prices, setPrices] = useState<Record<string, TypedPrice>>({});
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => { loadEngine().then(({ data: d }) => setData(d), () => undefined); }, []);
  if (!data) return <p className="s-muted">Loading the game data…</p>;
  return (
    <StartChoice<string> rows={START_ROWS} data={data} baseId="Boots_dex_int" level={82} shown={SHOES} league="Standard" caps={{ prefixes: 3, suffixes: 3 }}
      look={{ base: SHOES, ...(shoeArt ? { art: shoeArt } : {}), itemLevel: 82, wanted: () => ['30% increased Movement Speed'] }}
      rates={{ divine: 400, chaos: 10 }} money={(x) => formatCost(x)} canFracture form={{ cost: 353, bound: 'exact', own: false, fractures: false, price: '5 exalt' }}
      prices={prices} setPrice={(k, p) => setPrices((m) => ({ ...m, [k]: p }))} worth={(_r, _kept, update) => { update({ plain: 214, rare: 120, fractured: 190 }); return Promise.resolve(); }}
      picked={picked} onPick={(x) => setPicked(x === 'form' ? x : x.plan ?? null)} onStart={() => undefined}
      compare={(bases, update) => {
        update(bases.flatMap((base) => shapesOf(base.kind).map((shape): BaseResult<string> => ({ base, shape, way: shape === 'keep' ? 'none' : base.kind === 'fractured' ? 'already' : 'first', first: base.price,
          state: 'done', cost: base.price * (shape === 'first' || shape === 'firstWhole' ? 4 : 2) + START_COST[shape], plan: `${base.modId}|${base.kind}|${shape}` }))), 1);
        return Promise.resolve();
      }} />
  );
}

// Step 0's three ways: a sword's +5 melee skills, with a made-up cost to roll it.
function WaysDemo() {
  const [data, setData] = useState<PatchData | null>(null);
  const [prices, setPrices] = useState<ZeroPrices>({ buy: { text: '5', unit: 'divine' } });
  const [using, setUsing] = useState<{ way: BoughtWay; price: number } | null>(null);
  useEffect(() => { loadEngine().then(({ data: d }) => setData(d), () => undefined); }, []);
  if (!data) return <p className="s-muted">Loading the game data…</p>;
  return (
    <StepZeroWays want={{ modId: 'TwoHand_Swords/GlobalIncreaseMeleeSkillGemLevelWeapon', tierDisplay: 1 }} text="+5 to Level of all Melee Skills" rolled={77_600} success={0.25}
      orbs={{ fracturing: 1000, annul: 140, augment: 1, regal: 1, exalt: 1 }} data={data} baseId="TwoHand_Swords" level={82} shown="Greatsword" league="Standard" limits={{ prefixes: 3, suffixes: 3 }}
      rates={{ divine: 400, chaos: 15 }} money={(x) => `${(x / 400).toFixed(x < 4000 ? 1 : 0)} div`} white={240_000} prices={prices} setPrices={setPrices}
      using={using} onUse={(way, price) => setUsing({ way, price })} onBack={() => setUsing(null)} onOther={() => undefined} />
  );
}

/** A staff asked for at tier 3 or better, and what its crafts land as (made up). */
const STAFF = 'Striking Quarterstaff';
const PHYS = 'Quarterstaves/LocalPhysicalDamagePercent';
const SPEED = 'Quarterstaves/LocalIncreasedAttackSpeed';
const staffArt = baseArtUrl(STAFF);
const LANDS_TARGETS = [{ modId: PHYS, tierDisplay: 3 }, { modId: SPEED, tierDisplay: 3 }];
const landsAt = (phys: number, speed: number) => [{ modId: PHYS, tier: phys }, { modId: SPEED, tier: speed }];
const LANDS: Finishes = { runs: 4000, better: 0.83, typical: landsAt(2, 2), landed: [
  { finish: landsAt(3, 3), n: 680 }, { finish: landsAt(3, 2), n: 720 }, { finish: landsAt(2, 3), n: 1080 }, { finish: landsAt(2, 2), n: 120 },
  { finish: landsAt(2, 1), n: 560 }, { finish: landsAt(1, 3), n: 400 }, { finish: landsAt(1, 1), n: 440 }], odds: [
  { modId: PHYS, share: 1, tiers: [{ tier: 3, share: 0.35 }, { tier: 2, share: 0.44 }, { tier: 1, share: 0.21 }] },
  { modId: SPEED, share: 1, tiers: [{ tier: 3, share: 0.54 }, { tier: 2, share: 0.21 }, { tier: 1, share: 0.25 }] }] };
const LANDS_ASKED: CardItem = { rarity: 'rare', base: STAFF, ...(staffArt ? { art: staffArt } : {}), lines: [
  { lines: ['(135–154)% increased Physical Damage'], side: 'prefix', tier: 3, note: 'or better' },
  { lines: ['(20–22)% increased Attack Speed'], side: 'suffix', tier: 3, note: 'or better' }] };

function LandsDemo() {
  const [data, setData] = useState<PatchData | null>(null);
  useEffect(() => { loadEngine().then(({ data: d }) => setData(d), () => undefined); }, []);
  const mods = useMemo(() => {
    const all = data ? listMods(data, 'Quarterstaves') : null;
    return new Map(all ? [...all.prefixes, ...all.suffixes].map((m) => [m.id, m]) : []);
  }, [data]);
  if (!data) return <p className="s-muted">Loading the game data…</p>;
  return (
    <>
      <LikelyResult finishes={LANDS} asked={LANDS_ASKED} targets={LANDS_TARGETS} mods={mods} estimate={false} />
      <SellPicks data={data} baseId="Quarterstaves" targets={LANDS_TARGETS} league="Standard" rates={{ divine: 400 }} money={(x) => formatCost(x)}
        cost={300} bound="exact" owned={false} finishes={LANDS} mods={mods} />
    </>
  );
}

const AVOID_BASE = 'Boots_dex_int';
function AvoidDemo() {
  const [data, setData] = useState<PatchData | null>(null);
  const [list, setList] = useState<AvoidList>({ ...NEW_AVOID, tier: 4, no: [`${AVOID_BASE}/LocalAttributeRequirements`, `${AVOID_BASE}/Dexterity`] });
  useEffect(() => { loadEngine().then(({ data: d }) => setData(d), () => undefined); }, []);
  const view = useMemo(() => {
    if (!data) return null;
    const own = listMods(data, AVOID_BASE);
    return avoidView(data, list, [...own.suffixes, ...own.prefixes, ...listDesecrated(data, AVOID_BASE)], [], (m, tier) => m.tiers.some((t) => t.display <= tier && t.ilvl <= 82));
  }, [data, list]);
  if (!view) return <p className="s-muted">Loading the game data…</p>;
  return (
    <>
      <AvoidMods list={list} view={view} odds={{ prefix: 0.31, suffix: 0.46 }} onChange={setList} />
      <OkayCheck view={view} open={{ prefix: 0, suffix: 3 }} />
    </>
  );
}

function Library() {
  const [lib, setLib] = useState<{ data: PatchData; entries: Entry[] } | { err: string } | null>(null);
  useEffect(() => {
    loadEngine().then(({ data }) => {
      const ids = ['speed-boots', ...RECIPES.map((r) => r.id).filter((id) => id !== 'speed-boots')].slice(0, 3);
      // Made-up costs, so each grade's button reads as it does once the server has a saved plan.
      const grades = Object.fromEntries(GRADES.map((g, i): [string, GradeRecord] => [g.id, { cost: 400 / (i + 1), bound: 'exact', divine: 100, pricesOf: '2026-12-12' }]));
      const entries = ids.map((id) => RECIPES.find((r) => r.id === id)!).map((r) => pickEntry(data, recipeView(data, { ...r, grades })));
      setLib({ data, entries });
    }).catch((e: unknown) => setLib({ err: e instanceof Error ? e.message : String(e) }));
  }, []);
  if (!lib) return <p className="s-muted">Loading the game data…</p>;
  if ('err' in lib) return <p className="s-error">The game data did not load: {lib.err}</p>;
  return (
    <div className="lib-grid">
      {lib.entries.map((e) => (
        <LibraryCard key={e.key} e={e} all={lib.entries} data={lib.data} filters={NO_FILTERS} budget={undefined} today={undefined}
          saved={false} onSave={() => undefined} onOpen={() => undefined} />
      ))}
    </div>
  );
}

const COST_RATES = { divine: 330 };
/** The cost card's lines, and one part's list (made-up numbers). */
function CostsDemo() {
  const d = COST_RATES.divine;
  return (
    <>
      <div className="s-card"><CostRows total="193 div" rows={[{ key: 'first', label: 'First white base', cost: '1.0 div' }, { key: '1', label: 'Part 1 · Get the prefixes', cost: '8.5 div' },
        { key: '2', label: 'Part 2 · Then the suffixes', cost: '182 div' }, { key: 'q', label: 'After the mods · Raise the quality again', cost: '1.9 div', more: 'about 12 × Flesh Catalyst' }]} /></div>
      <div className="s-card"><PartCosts part={1} cost={8.5 * d} rates={COST_RATES} inDivine icon={(n) => <Icons names={[n]} size={24} />} nameOf={(n) => n}
        lines={[{ name: 'Chaos Orb', count: 89, cost: 5.2 * d }, { name: 'Orb of Annulment', count: 5.8, cost: 2.5 * d }, { name: 'Flesh Catalyst', count: 3.1, cost: 0.5 * d }, { name: 'Omen of Dextral Crystallisation', count: 0.5, cost: 0.2 * d },
          { name: 'Greater Exalted Orb', count: 6.4, cost: 0.1 * d }, { name: 'Exalted Orb', count: 0.5, cost: 0.5 }]} /></div>
    </>
  );
}

export function DesignApp() {
  const [values] = useState(tokenValues);
  return (
    <>
      <SiteNav page="planner" onTour={() => undefined} />
      <main className="s-page dr">
        <header className="s-head">
          <h1>Design reference</h1>
          <p>Every look on poecraftingsolver.com, drawn by the site&rsquo;s own components and stylesheets with made-up
            example items. <b>Every new mockup starts from this page</b>: copy these pieces and their class names, and
            draw anything new in these colours and fonts. Change a component and this page changes with it.</p>
        </header>

        <nav className="dr-toc" aria-label="On this page">
          {[['colours', 'Colours'], ['type', 'Type'], ['controls', 'Buttons and inputs'], ['nav', 'Site menu'], ['item', 'Item box'],
            ['quality', 'Quality'], ['mini', 'Step card item'], ['step', 'Step card'], ['buy', 'Buy instead'], ['average', 'What a craft lands as'], ['fill', 'Fill in the price'], ['bases', 'Start from a bought base'], ['fracture', 'Which mod to fracture'], ['ways', 'Three ways to get part 0'], ['avoid', 'Mods you don’t want'], ['library', 'Library card'], ['calculating', 'Calculating'], ['rules', 'Rules']].map(([id, label]) => (
            <a key={id} href={`#${id}`}>{label}</a>
          ))}
        </nav>

        <Section id="colours" title="Colours" source="src/simple/*.css (:root)">
          {TOKEN_GROUPS.map((g) => (
            <div key={g.title} className="dr-group">
              <h3>{g.title}</h3>
              <p className="s-muted">{g.note}</p>
              <ul className="dr-swatches">
                {g.tokens.map((t) => (
                  <li key={t.name}>
                    <span className="dr-chip" style={{ background: `var(${t.name})` }} />
                    <span><code>{t.name}</code> <span className="dr-val">{values[t.name] ?? ''}</span><br /><span className="s-muted">{t.use}</span></span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <h3>Other tokens</h3>
          <ul className="dr-list">{OTHER_TOKENS.map((t) => <li key={t.name}><code>{t.name}</code> {t.use}</li>)}</ul>
        </Section>

        <Section id="type" title="Type" source="src/simple/simple.css, public/fonts/fonts.css">
          <div className="s-card">
            <h1 className="dr-h1">Page title (h1, --display, --rare)</h1>
            <h2>Section heading (h2, --display)</h2>
            <h3>Sub-heading (h3, --display, --rare)</h3>
            <h4>Small heading (h4, --display, --accent)</h4>
            <p>Body text: 16px Source Sans 3 in --ink, numbers tabular. <a href="#type">A link is the accent.</a></p>
            <p className="s-muted">Secondary text (.s-muted).</p>
            <p className="s-fine">Small print (.s-fine), 13.5px.</p>
            <p className="s-error">An error (.s-error).</p>
          </div>
        </Section>

        <Section id="controls" title="Buttons, inputs and boxes" source="src/simple/simple.css">
          <div className="s-card">
            <div className="s-row">
              <button className="s-primary">Find the cheapest way</button>
              <button>Plain button</button>
              <button className="s-secondary">Secondary</button>
              <button className="s-x">Small</button>
              <button disabled>Disabled</button>
            </div>
            <div className="s-row">
              <label>Price box (type=text, read by parsePrice)<input type="text" placeholder="1 div" /></label>
              <label>A choice<select><option>Most popular</option><option>Cheapest</option></select></label>
              <label className="s-check"><input type="checkbox" defaultChecked /> A tick box</label>
            </div>
            <div className="s-tabs"><button className="on">One step at a time</button><button>Whole recipe</button></div>
            <p className="s-caveat"><b>A note (.s-caveat):</b> a number the app can&rsquo;t know exactly says so here.</p>
            <p className="s-fine">Cards are <code>.s-card</code>: --panel, a --line border, 10px corners.</p>
          </div>
        </Section>

        <Section id="twoways" title="One line fits two modifiers" source="src/simple/TwoWaysNote.tsx, simple.css"><TwoWaysDemo /></Section>

        <Section id="nav" title="Site menu" source="src/simple/SiteNav.tsx">
          <p>The menu at the top of this page is the real one. On a phone it becomes a bar along the bottom (five items;
            Profit crafts and Crafting tips sit in the footer there). Profit crafts opens the Discord&rsquo;s #profit-crafts.</p>
        </Section>

        <Section id="discord" title="Discord banner" source="src/simple/DiscordBanner.tsx, simple.css">
          <p>The big invite under the planner&rsquo;s heading, in Discord&rsquo;s own purple so it stands apart from the gold. Its
            &times; hides it for good in that browser; the footer's Report a bug button opens the server's #bug-reports. (Hidden here too once dismissed.)</p>
          <DiscordBanner />
        </Section>

        <Section id="profit-discord" title="Profit crafts on Discord" source="src/simple/ProfitOnDiscord.tsx, ShareProfit.tsx, simple.css">
          <p>What the old Profit crafts address shows, and the button on &ldquo;Sell it?&rdquo; once a saved price beats the cost.</p>
          <ProfitOnDiscord />
          <div className="s-card"><ShareProfit text="Gold Amulet" /></div>
        </Section>

        <Section id="bug" title="Report a bug button" source="src/simple/ReportBug.tsx, simple.css">
          <p>The big red button at the top of the footer, on every page. It opens the Discord&rsquo;s #bug-reports channel in a new
            tab and first copies the craft on screen, so the player can paste it into the report.</p>
          <div className="s-fine"><ReportBug craft={() => 'Base: Bladed Shoes (item level 82)'} /></div>
        </Section>

        <Section id="source" title="Source code line" source="src/simple/SourceCredit.tsx, simple.css">
          <p>The first line of the footer, on every page of the planner: the credit, with the engine&rsquo;s name linked to its own
            project, and this site&rsquo;s source code. The licence (AGPL-3.0) asks for it, so it always stays.</p>
          <div className="s-fine"><SourceCredit built="Built on the POE2_HTC engine (AGPL-3.0)." source="Source code" /></div>
        </Section>

        <Section id="item" title="Item box" source="src/simple/ItemCard.tsx, polish.css">
          <p>One box everywhere an item is shown (planner, goal, overlay): the game&rsquo;s tooltip name plate, the base&rsquo;s
            real picture, item level and slots, P1/S1 tags, faint open-slot rows. White base, magic, and a goal (framed gold)
            holding a fractured and a desecrated mod. A group of interchangeable mods (&ldquo;Group ticked&rdquo; on the craft
            form) is drawn as one framed block in its side&rsquo;s colour under an &ldquo;Any 1 of these 3&rdquo; head, its members
            together wherever the player listed them; an open slot sits with its own side.</p>
          <div className="dr-items">
            <ItemCard item={WHITE} caption="Where you start" />
            <ItemCard item={MAGIC} caption="A magic item" />
            <ItemCard item={GOAL} caption="The item you want" />
            <ItemCard item={GROUPED} caption="A goal with &ldquo;any 1 of these 3&rdquo; groups" />
          </div>
        </Section>

        <Section id="quality" title="Quality" source="src/simple/QualityStep.tsx, QualityCards.tsx, qualityStep.css">
          <p>The box a player types the quality they want in, with what it takes, and the last step, after the mods,
            that raises the finished item to it.</p>
          {QUALITY && <QualityBox text="" usual={20} source={QUALITY.source} limit={20} plan={QUALITY} money={exWords} onText={() => undefined} />}
          {QUALITY && <FinishCard quality={QUALITY} level={82} money={exWords} />}
        </Section>

        <Section id="mini" title="Step card item" source="src/simple/MiniCard.tsx, stepcard.css">
          <p>The smaller item a step card draws for the item you hold and each result: wanted mods in full colour with their
            tier tag, junk faded, the mod a roll added marked new, the one it took off struck through in red.</p>
          <div className="dr-minis">
            <MiniCard rarity="rare" base={SHOES} lines={MINI} art={shoeArt} level={82} caps={{ prefixes: 3, suffixes: 3 }} />
          </div>
        </Section>

        <Section id="step" title="Step card" source="src/simple/LevelLadder.tsx, stepcard.css, simple.css">
          <p>One step at a time with Back and Forward: the item you hold on the left, the orb to use (its real picture), then
            every result with its chance, tinted by what it does to the craft. Click the numbered steps to walk them.</p>
          <StepCard />
        </Section>

        <Section id="costs" title="What the craft and each part cost" source="src/simple/PartCosts.tsx, simple.css"><CostsDemo /></Section>
        <Section id="buy" title="Or skip the start: buy one of these" source="src/simple/BuyInstead.tsx, stepcard.css, buyItem.css">
          <p>In the cost card, the two half-made items that save the most if bought instead of crafted: the item, what it is
            worth, how many you would buy, and a price box. Every step card whose item is worth buying has &ldquo;Buy this item
            instead&rdquo; under it and the same choice across its foot: type a price, such as 20, for what each way costs and
            which to do. (Costs made up.)</p>
          <BuyDemo />
        </Section>

        <Section id="average" title="What a craft lands as, and sells for" source="src/simple/LikelyResult.tsx, SellPicks.tsx, average.css">
          <p>Under a plan&rsquo;s cost: one sentence, ten items lit for how often the craft beats the ask, and the item asked for
            beside a typical one. Under it, &ldquo;Sell it?&rdquo; on one result, a tier picked for each mod, saying how many crafts are
            at least that good. Every mod&rsquo;s chance of each tier folds away behind a click. (Results made up.)</p>
          <div className="s-summary"><LandsDemo /></div>
        </Section>

        <Section id="pricefield" title="A price box of the form" source="src/simple/PriceFieldBox.tsx, simple.css"><PriceFieldDemo /></Section>
        <Section id="sockets" title="Sockets on the base" source="src/simple/SocketChoice.tsx, simple.css">
          <p>Under the item level, for a white base that takes runes: the usual base, or the rarer one with a socket more, which
            every trade search of the craft then asks for. A price typed for the other kind stays, and says so until it changes.</p>
          <SocketsDemo />
        </Section>
        <Section id="startpicker" title="Mods already on the starting item" source="src/simple/StartPicker.tsx, startPicker.css">
          <p>Under &ldquo;An item with mods&rdquo;, for an item not pasted: search or browse, then set each mod&rsquo;s tier and whether it
            is fractured (framed gold), and say if the item is Magic or Rare where it could be either.</p>
          <StartPickerDemo />
        </Section>
        <Section id="fill" title="Fill in the price" source="src/simple/FillPrice.tsx, fillPrice.css">
          <p>Beside a trade link, for a player with the price add-on: one press runs that link&rsquo;s search and puts the
            average of the 5 cheapest listings in the box. Without the add-on the link stands alone. (This page answers in
            the add-on&rsquo;s place, with made-up listings.)</p>
          <FillDemo />
        </Section>

        <Section id="bases" title="Start from a bought base?" source="src/simple/FindBases.tsx, findBases.css">
          <p>Under the cost card: price the bases that already hold one of the wanted mods, fractured or not, and see which
            makes the craft cheapest. Type a price and press &ldquo;Compare&rdquo; for the answer card and the list of
            everything compared. (Costs made up.)</p>
          <div className="s-summary"><BasesDemo /></div>
        </Section>

        <Section id="start" title="Which base should you start with?" source="src/simple/StartChoice.tsx, startChoice.css">
          <p>Under the form of a craft that weighs the Fracturing Orb: every base to start from, what each is worth, and once priced,
            what the whole craft costs from it. Type a price and press &ldquo;Show my plan&rdquo;. (Costs made up.)</p>
          <div className="s-summary"><StartDemo /></div>
        </Section>

        <Section id="ways" title="Three ways to get part 0" source="src/simple/StepZeroWays.tsx, stepZeroWays.css">
          <p>On the first step of a plan that locks a mod in: roll the item, buy one with the mod and fracture it, or buy one
            already fractured. Clear the price to see the most a base is worth. (Costs made up.)</p>
          <WaysDemo />
        </Section>

        <Section id="avoid" title="Mods you don&rsquo;t want" source="src/simple/AvoidMods.tsx, avoid.css">
          <p>The craft form&rsquo;s third choice for the other open slots: tap a mod to cross it out, set the lowest tier that is
            okay, and read the chance under the list. The second box sits under the plan. (Chances made up.)</p>
          <AvoidDemo />
        </Section>

        <Section id="library" title="Library card" source="src/simple/LibraryCard.tsx, libraryFrame.css, library.css">
          <p>The craft library&rsquo;s wall of item cards in a bronze frame: the base&rsquo;s picture, its mods in their colours, a
            button per grade with its cost. (The costs here are made up.)</p>
          <Library />
        </Section>

        <Section id="calculating" title="While a craft is worked out" source="src/simple/HeldPlan.tsx, held.css">
          <p>Where the steps will show, while the search still runs (steps stay hidden until it ends, the maintainer&rsquo;s call
            2026-12-11). Something moves the whole time the computer works: the ring spins, the hourglass turns, the bar&rsquo;s
            stripes drift and the clock ticks (design C, 2026-12-16). &ldquo;Reduce motion&rdquo; makes it a slow pulse. The small
            bar by the Find button uses the same ring.</p>
          <HeldSteps fraction={0.62} count={{ k: 'run.steps', p: { done: 7, count: 9 } }} now={[{ k: 'order.prefixes' }, { k: 'stage.step2.suffixes' }]}
            since={clock.now() - 220_000} usual="run.time.thirty" onStop={() => undefined} sound={false} />
        </Section>

        <Section id="rules" title="Rules every design follows" source="docs/DESIGN-REFERENCE.md, docs/PRODUCT-RULES.md">
          <ul className="dr-list">
            <li>Start every mockup from this page: reuse its components and class names; never redraw an item, a step card or a library card by hand.</li>
            <li>Prefix blue, suffix purple, desecrated green (only desecrated), fractured gold; a target item is framed gold.</li>
            <li>Real game art for every item, orb, omen, bone and Lock (the art list in data/simple/base_art.json).</li>
            <li>Items read left to right like trade-site cards: the item you hold, the currency, then the outcomes.</li>
            <li>Plain words, no jargon; a new name is explained the first time it appears.</li>
            <li>A number the app can&rsquo;t know exactly says so (estimate, &ldquo;at most&rdquo;, &ldquo;at least&rdquo;).</li>
            <li>Effects: hover lift, step slide, outcomes in turn, orb pulse, one gold light on the finished item, rune seat. No sparkles or 3D tilt; none under Reduce motion or in the overlay.</li>
            <li>Controls at least 44px tall on the library and phone; one accent (amber) for the action.</li>
          </ul>
        </Section>
      </main>
    </>
  );
}
