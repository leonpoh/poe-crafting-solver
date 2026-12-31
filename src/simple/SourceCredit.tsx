// The footer's credit: "Built on the POE2_HTC engine (AGPL-3.0). · Source code". The engine's name links to
// its own project, wherever a language puts it in the sentence. The simulator's footer says the same (simulator/index.html).
import { ENGINE_NAME, ENGINE_URL, SOURCE_URL } from '../lib/sourceLinks.ts';

export function SourceCredit({ built, source }: { built: string; source: string }) {
  const [before, ...after] = built.split(ENGINE_NAME);
  return (
    <p className="s-source">
      {before}<a href={ENGINE_URL} target="_blank" rel="noopener noreferrer">{ENGINE_NAME}</a>{after.join(ENGINE_NAME)}
      {' · '}<a className="s-source-code" href={SOURCE_URL} target="_blank" rel="noopener noreferrer">{source}</a>
    </p>
  );
}
