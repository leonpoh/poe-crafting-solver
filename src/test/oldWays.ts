// THE OLD WAYS OF WORKING OUT WHAT A STEP CARD SAYS, looked for in the source itself. Four causes stood behind most of the step cards' bugs
// (docs/engineering-notes.md, "No spot goes back to the old ways"): mods told apart by their words, a second place that works out a result, a part's ending read
// apart from `handOver`, and sentences joined from pieces. Each was replaced by one place that knows, and ten of the next scan's thirteen
// bugs were spots still doing it the old way (2026-12-31). This reads the TypeScript program, so it goes by what a value IS (a plan's mod, a
// card's line), not by how a variable is called.
import path from 'node:path';
import ts from 'typescript';

export type Way = 'words' | 'views' | 'parts' | 'joined';
export interface Spot { readonly way: Way; /** From the repository's root. */ readonly file: string; readonly line: number; /** The code, on one line. */ readonly code: string }

/** The words of a plan's own things, by the type that has them: two of these are never compared to say which mod is which. */
const WORDS: Readonly<Record<string, readonly string[]>> = {
  PolicyMod: ['text'],
  EnginePolicyNode: ['desecratedTarget', 'fracturedTarget', 'fracturedAlso'],
  MiniLine: ['t', 'stands', 'spare'],
  WalkStep: ['hope', 'next', 'have'], Result: ['what'], Offer: ['what'], WhyResult: ['what'], Change: ['said'],
};
const ASKS = new Set(['includes', 'startsWith', 'endsWith', 'indexOf', 'match', 'split', 'replace', 'test', 'exec', 'has', 'get', 'search', 'localeCompare']);
const EQUAL = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken]);
/** What says a mod or a line in words: a sentence with one in it goes through `phrase` or `inRow`. */
const NAMES = new Set(['named', 'wanted', 'nameIn', 'lowLine', 'namedOn', 'inRow', 'phrase', 'cameOff', 'sided', 'modNamed', 'inWayLine', 'spareLine']);
const SENTENCE = new Set(['phrase', 'inRow', 'said']);
/** Who may work out what a move did, and who may read how a part ended. */
const VIEWS = new Set(['walkthrough', 'walkOf', 'cardReader', 'rowWords', 'rollWords', 'outcomeChanges', 'outcomeWords', 'changesBetween', 'changesWords', 'didWords', 'movedMods', 'countedMoves', 'finishMoves', 'ladderIndex', 'headOf', 'levelsOf', 'linesReader', 'finishReader']);
const PARTS = new Set(['knownEndings', 'landedEndings', 'okayEndings', 'indexEndings']);

export function program(root: string): ts.Program {
  const file = path.join(root, 'tsconfig.json');
  const conf = ts.parseJsonConfigFileContent(ts.readConfigFile(file, (f) => ts.sys.readFile(f)).config, ts.sys, root);
  return ts.createProgram(conf.fileNames.filter((f) => !/\.test\.tsx?$/.test(f)), { ...conf.options, noEmit: true });
}

/** Every such spot in the files `mine` picks. */
export function oldWays(prog: ts.Program, root: string, mine: (file: string) => boolean): Spot[] {
  const check = prog.getTypeChecker(), out: Spot[] = [];
  /** Whether `n` reads the words of a plan's thing. */
  const reads = (n: ts.Node): boolean => {
    if (ts.isPropertyAccessExpression(n)) {
      const at = check.getSymbolAtLocation(n.name);
      for (const d of at?.declarations ?? []) {
        const of = d.parent as ts.Node & { name?: ts.Identifier }, owner = ts.isInterfaceDeclaration(of) ? of.name.text : ts.isTypeLiteralNode(of) && ts.isTypeAliasDeclaration(of.parent) ? of.parent.name.text : '';
        if (WORDS[owner]?.includes(n.name.text)) return true;
      }
    }
    // A function in an argument says what it does with the words itself.
    return !ts.isFunctionLike(n) && ts.forEachChild(n, (c) => reads(c) || undefined) === true;
  };
  const nameOf = (e: ts.Expression): string => (ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.name.text : '');
  const says = (n: ts.Node): boolean => (ts.isCallExpression(n) && NAMES.has(nameOf(n.expression))) || (!ts.isFunctionLike(n) && (isLine(n) || ts.forEachChild(n, (c) => says(c) || undefined) === true));
  const isLine = (n: ts.Node): boolean => ts.isPropertyAccessExpression(n) && ['t', 'text', 'desecratedTarget', 'fracturedTarget'].includes(n.name.text) && reads(n);
  for (const src of prog.getSourceFiles()) {
    const file = path.relative(root, src.fileName).split(path.sep).join('/');
    if (src.isDeclarationFile || !mine(file)) continue;
    const put = (way: Way, n: ts.Node): void => { out.push({ way, file, line: src.getLineAndCharacterOfPosition(n.getStart(src)).line + 1, code: n.getText(src).replace(/\s+/g, ' ') }); };
    const walk = (n: ts.Node, inPhrase: boolean): void => {
      if (ts.isBinaryExpression(n) && EQUAL.has(n.operatorToken.kind) && ![n.left, n.right].some((x) => ts.isIdentifier(x) && x.text === 'undefined') && (reads(n.left) || reads(n.right))) put('words', n);
      if (ts.isCallExpression(n)) {
        const called = nameOf(n.expression);
        if (ts.isPropertyAccessExpression(n.expression) && ASKS.has(called) && (reads(n.expression.expression) || n.arguments.some(reads))) put('words', n);
        if (VIEWS.has(called)) put('views', n.expression);
        if (PARTS.has(called)) put('parts', n.expression);
        if (called === 'join' && n.arguments[0] && ts.isStringLiteral(n.arguments[0]) && /^ (?:and|or) $/.test(n.arguments[0].text)) put('joined', n);
      }
      if (!inPhrase && ts.isTemplateExpression(n) && /[A-Za-z]{2}/.test([n.head, ...n.templateSpans.map((s) => s.literal)].map((x) => x.text).join(' ')) && n.templateSpans.some((s) => says(s.expression))) put('joined', n);
      const inside = inPhrase || (ts.isCallExpression(n) && SENTENCE.has(nameOf(n.expression)));
      ts.forEachChild(n, (c) => walk(c, inside));
    };
    walk(src, false);
  }
  return out;
}
