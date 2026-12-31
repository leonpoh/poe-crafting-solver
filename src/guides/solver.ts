// Crafting solver vs simulator: what this site does compared with a crafting simulator. No game rules here; the
// claims about the planner are the docs' (docs/HOW-A-CRAFT-IS-PLANNED.md: every outcome of every step, the average
// cost over many tries, prices from poe.ninja).
import type { Guide } from './kit.tsx';

export const solverGuide: Guide = {
  slug: 'solver-vs-simulator',
  title: 'PoE2 crafting solver vs crafting simulator: which do you need? – PoE Crafting Solver',
  description: 'The difference between a Path of Exile 2 crafting simulator, which lets you click orbs and see random results, and a crafting solver, which works out the cheapest plan and its average cost before you spend anything.',
  h1: 'Crafting solver vs crafting simulator',
  lede: 'A <b>simulator</b> lets you practise: you click an orb and see one random result. A <b>solver</b> plans: it looks at every result every step could have and tells you the cheapest way to reach your item, and what it will cost on average.',
  minutes: 3,
  icon: 'Divine Orb',
  blurb: 'Practise with random clicks, or get the cheapest plan and its cost. What each tool is good for.',
  body: () => `
      <section>
        <h2>Side by side</h2>
        <table class="g-table">
          <thead><tr><th></th><th>Crafting simulator</th><th>Crafting solver</th></tr></thead>
          <tbody>
            <tr><td>You get</td><td>One random result per click</td><td>A step-by-step plan for every result</td></tr>
            <tr><td>Cost</td><td>What your practice run happened to cost</td><td>The average over many tries, plus how bad an unlucky run gets</td></tr>
            <tr><td>Next step</td><td>You decide</td><td>Each step says what to do after each result, including when to start over</td></tr>
            <tr><td>Prices</td><td>Often none; <a href="/simulator/">ours</a> shows what each click costs</td><td>Today’s prices from poe.ninja</td></tr>
            <tr><td>Good for</td><td>Learning how orbs feel, testing an idea</td><td>Deciding whether a craft is worth it and doing it as cheaply as possible</td></tr>
          </tbody>
        </table>
      </section>
      <section>
        <h2>Why one run tells you little</h2>
        <p>Crafting is a chain of random steps. A simulator run that finished in five orbs might take fifty the next time. To know what a craft really costs you have to count every way it can go, how likely each one is, and what you would do next in each case. That is the solver’s job.</p>
        <p>The answer is an <b>average cost</b>: what the craft costs over many tries, counting every miss and start over. The site also plays the plan out many times to show the spread, for example “9 in 10 crafts cost less than X”.</p>
      </section>
      <section>
        <h2>What a plan looks like</h2>
        <ol>
          <li>You pick a base and the mods you want, at the tier you need.</li>
          <li>The solver works out the cheapest way to get there from a white item, or from an item you already have.</li>
          <li>You follow it one step card at a time: use this orb, here is every way it can land, and what to do next for each.</li>
        </ol>
        <p>Read the <a href="/guide/">how-to guide</a> for a walk-through, or <a href="/">plan a craft</a> now.</p>
      </section>
      <section>
        <h2>Use both</h2>
        <p>They answer different questions. Practise with a simulator if you want to learn how the orbs feel. When it is your own currency on the line, plan with a solver first.</p>
        <p>This site has both: try orbs on any base in the <a href="/simulator/">crafting simulator</a>, with the odds of every click, then plan the real craft from the item you made.</p>
      </section>`,
};
