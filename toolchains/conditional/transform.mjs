import ts from 'typescript';
import MagicString from 'magic-string';

export const BUILTIN_CONDITIONAL_FLAGS = Object.freeze([
  'APP', 'H5', 'MP', 'MP-WEIXIN', 'MP-ALIPAY', 'APP-ANDROID', 'APP-IOS', 'APP-HARMONY', 'DEVELOPMENT', 'PRODUCTION',
]);
const builtinNames = new Set(BUILTIN_CONDITIONAL_FLAGS);
const flagName = /^[A-Za-z_][A-Za-z\d_-]*$/;
const directiveCandidate = /^[\t ]*(?:\/\/[\t ]*|\/\*[\t ]*|<!--[\t ]*)#(?:ifdef|ifndef|else|endif|elif|if)(?=[\t ]|$|\*\/|-->)/m;

/** Cheap candidate check; the transform subsequently verifies real comment tokens. */
export function mayHaveConditionalDirectives(source) {
  return directiveCandidate.test(source);
}

export function createConditionalContext({ target, mode, platform, defines = {} } = {}) {
  if (!['app', 'h5', 'mp-weixin', 'mp-alipay'].includes(target)) throw new Error('[Mizar conditional compilation] target must be app, h5, mp-weixin or mp-alipay.');
  if (!['development', 'production'].includes(mode)) throw new Error('[Mizar conditional compilation] mode must be development or production.');
  if (platform !== undefined && !['android', 'ios', 'harmony'].includes(platform)) throw new Error('[Mizar conditional compilation] platform must be android, ios or harmony.');
  if (platform !== undefined && target !== 'app') throw new Error('[Mizar conditional compilation] platform is only valid for the app target.');
  if (!defines || typeof defines !== 'object' || Array.isArray(defines)) throw new Error('[Mizar conditional compilation] defines must be a Record<string, boolean>.');
  const flags = Object.assign(Object.create(null), {
    APP: target === 'app', H5: target === 'h5', MP: target === 'mp-weixin' || target === 'mp-alipay', 'MP-WEIXIN': target === 'mp-weixin', 'MP-ALIPAY': target === 'mp-alipay',
    'APP-ANDROID': target !== 'app' ? false : platform === undefined ? null : platform === 'android',
    'APP-IOS': target !== 'app' ? false : platform === undefined ? null : platform === 'ios',
    'APP-HARMONY': target !== 'app' ? false : platform === undefined ? null : platform === 'harmony',
    DEVELOPMENT: mode === 'development', PRODUCTION: mode === 'production',
  });
  for (const [name, value] of Object.entries(defines)) {
    if (!flagName.test(name)) throw new Error(`[Mizar conditional compilation] Invalid custom flag "${name}".`);
    if (builtinNames.has(name)) throw new Error(`[Mizar conditional compilation] Custom defines cannot override the built-in flag "${name}".`);
    if (typeof value !== 'boolean') throw new Error(`[Mizar conditional compilation] Custom flag "${name}" must be boolean.`);
    flags[name] = value;
  }
  return Object.freeze({ target, mode, platform, flags: Object.freeze(flags) });
}

function failure(filename, line, message) {
  return new Error(`[Mizar conditional compilation] ${filename}:${line}: ${message}`);
}

function evaluateExpression(expression, context, filename, line) {
  const tokens = [];
  let offset = 0;
  while (offset < expression.length) {
    if (/\s/.test(expression[offset])) { offset++; continue; }
    const rest = expression.slice(offset);
    const match = /^(?:\|\||&&|[!()]|[A-Za-z_][A-Za-z\d_-]*)/.exec(rest);
    if (!match) throw failure(filename, line, `Invalid condition near "${rest}"; use flags, ||, &&, ! and parentheses.`);
    tokens.push(match[0]); offset += match[0].length;
  }
  if (!tokens.length) throw failure(filename, line, 'A condition is required after #ifdef or #ifndef.');
  let index = 0;
  const peek = () => tokens[index];
  function primary() {
    const token = tokens[index++];
    if (token === '!') return !primary();
    if (token === '(') {
      const value = or();
      if (tokens[index++] !== ')') throw failure(filename, line, 'Missing closing parenthesis in condition.');
      return value;
    }
    if (!token || !flagName.test(token)) throw failure(filename, line, `Expected a flag or condition, received "${token ?? 'end of condition'}".`);
    if (!Object.hasOwn(context.flags, token)) throw failure(filename, line, `Unknown flag "${token}". Declare custom flags in mizar.config.ts conditionalCompilation.defines.`);
    const value = context.flags[token];
    if (value === null) throw failure(filename, line, `"${token}" requires a specific App platform. Build with --platform android, --platform ios or --platform harmony.`);
    return value;
  }
  function and() {
    let value = primary();
    while (peek() === '&&') {
      index++;
      // Always parse/evaluate both operands: unknown or ambiguous flags must not
      // disappear just because a previous operand happened to short-circuit.
      const right = primary(); value = value && right;
    }
    return value;
  }
  function or() {
    let value = and();
    while (peek() === '||') { index++; const right = and(); value = value || right; }
    return value;
  }
  const value = or();
  if (index !== tokens.length) throw failure(filename, line, `Unexpected token "${peek()}" in condition.`);
  return value;
}

const canEndExpression = new Set([
  ts.SyntaxKind.Identifier, ts.SyntaxKind.PrivateIdentifier, ts.SyntaxKind.NumericLiteral, ts.SyntaxKind.BigIntLiteral,
  ts.SyntaxKind.StringLiteral, ts.SyntaxKind.RegularExpressionLiteral, ts.SyntaxKind.NoSubstitutionTemplateLiteral,
  ts.SyntaxKind.TemplateTail, ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword,
  ts.SyntaxKind.ThisKeyword, ts.SyntaxKind.SuperKeyword, ts.SyntaxKind.CloseParenToken, ts.SyntaxKind.CloseBracketToken,
  ts.SyntaxKind.CloseBraceToken, ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken,
]);

/** Token scanning works before module resolution and does not require valid inactive imports. */
function scriptComments(source, start, end, output, { interpolation = false, jsx = false } = {}) {
  const text = source.slice(start, end);
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, jsx ? ts.LanguageVariant.JSX : ts.LanguageVariant.Standard, text);
  const protectedRanges = new Map();
  // TypeScript's tolerant parser knows regex/JSX lexical contexts that a generic
  // scanner cannot infer (for example a regex after a control-flow ')'). Parse
  // diagnostics are deliberately not errors here: inactive code is not compiled.
  const ast = ts.createSourceFile(jsx ? 'conditional.tsx' : 'conditional.ts', text, ts.ScriptTarget.Latest, true, jsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  function protect(node) {
    if (node.kind === ts.SyntaxKind.RegularExpressionLiteral || node.kind === ts.SyntaxKind.JsxText) {
      protectedRanges.set(node.getStart(ast), node.end);
    }
    ts.forEachChild(node, protect);
  }
  protect(ast);
  const templates = [];
  let previous;
  let braces = 0;
  while (true) {
    let token = scanner.scan();
    const tokenStart = scanner.getTokenPos();
    if (token === ts.SyntaxKind.EndOfFileToken) return end;
    const protectedEnd = protectedRanges.get(tokenStart);
    if (protectedEnd !== undefined) {
      scanner.setTextPos(protectedEnd); previous = ts.SyntaxKind.RegularExpressionLiteral; continue;
    }
    if ([ts.SyntaxKind.SlashToken, ts.SyntaxKind.SlashEqualsToken].includes(token) && !canEndExpression.has(previous)) {
      token = scanner.reScanSlashToken(false);
    }
    if (token === ts.SyntaxKind.SingleLineCommentTrivia || token === ts.SyntaxKind.MultiLineCommentTrivia) {
      output.push({ start: start + tokenStart, end: start + scanner.getTextPos(), syntax: 'script' }); continue;
    }
    if (token >= ts.SyntaxKind.FirstTriviaToken && token <= ts.SyntaxKind.LastTriviaToken) continue;
    if (token === ts.SyntaxKind.TemplateHead) templates.push('template');
    else if (token === ts.SyntaxKind.OpenBraceToken) {
      braces++;
      if (templates.length) templates.push('brace');
    } else if (token === ts.SyntaxKind.CloseBraceToken) {
      if (templates.at(-1) === 'template') {
        token = scanner.reScanTemplateToken(false);
        if (token === ts.SyntaxKind.TemplateTail) templates.pop();
      } else {
        if (templates.at(-1) === 'brace') templates.pop();
        if (interpolation && !braces && text[scanner.getTextPos()] === '}') return start + scanner.getTextPos() + 1;
        braces = Math.max(0, braces - 1);
      }
    }
    previous = token;
  }
}

function styleComments(source, start, end, output, lineComments) {
  let index = start;
  while (index < end) {
    const character = source[index];
    if (character === '"' || character === "'") {
      const quote = character; index++;
      while (index < end) {
        if (source[index] === '\\') { index += 2; continue; }
        if (source[index++] === quote) break;
      }
    } else if (source.startsWith('/*', index)) {
      const close = source.indexOf('*/', index + 2);
      const finish = close < 0 || close >= end ? end : close + 2;
      output.push({ start: index, end: finish, syntax: 'style' }); index = finish;
    } else if (lineComments && source.startsWith('//', index)) {
      let finish = index + 2;
      while (finish < end && !/[\r\n]/.test(source[finish])) finish++;
      output.push({ start: index, end: finish, syntax: 'style' }); index = finish;
    } else index++;
  }
}

function markupComments(source, start, end, output) {
  let index = start;
  while (index < end) {
    if (source.startsWith('<!--', index)) {
      const close = source.indexOf('-->', index + 4);
      const finish = close < 0 || close >= end ? end : close + 3;
      output.push({ start: index, end: finish, syntax: 'markup' }); index = finish;
    } else if (source.startsWith('{{', index)) {
      // Vue expressions can contain multiline template strings and text which
      // looks like HTML comments. They are JavaScript, not template directives.
      index = scriptComments(source, index + 2, end, [], { interpolation: true });
    } else if (source[index] === '<') {
      const opening = /^<\s*(script|style)\b/i.exec(source.slice(index, end));
      let finish = index + 1;
      let quote;
      while (finish < end) {
        const character = source[finish++];
        if (quote) { if (character === quote) quote = undefined; }
        else if (character === '"' || character === "'") quote = character;
        else if (character === '>') break;
      }
      if (opening && source[finish - 1] === '>' && source[finish - 2] !== '/') {
        const closing = new RegExp(`</\\s*${opening[1]}\\s*>`, 'ig'); closing.lastIndex = finish;
        const match = closing.exec(source);
        const contentEnd = match && match.index < end ? match.index : end;
        if (opening[1].toLowerCase() === 'script') scriptComments(source, finish, contentEnd, output);
        else {
          const attributes = source.slice(index, finish);
          const language = /\blang\s*=\s*(?:["']([^"']+)["']|([^\s>]+))/i.exec(attributes);
          styleComments(source, finish, contentEnd, output, ['scss', 'sass', 'less'].includes((language?.[1] ?? language?.[2] ?? 'css').toLowerCase()));
        }
        index = match && match.index < end ? match.index + match[0].length : end;
      } else index = finish;
    } else index++;
  }
}

function commentDirectives(source, filename) {
  const [clean, query = ''] = filename.split('?');
  const extension = /\.([^.\/]+)$/.exec(clean)?.[1]?.toLowerCase();
  const comments = [];
  if (extension === 'vue') {
    const type = new URLSearchParams(query).get('type');
    if (type === 'style' && !/<(?:template|script|style)\b/.test(source)) styleComments(source, 0, source.length, comments, true);
    else if (type === 'script' && !/<(?:template|script|style)\b/.test(source)) scriptComments(source, 0, source.length, comments);
    else markupComments(source, 0, source.length, comments);
  } else if (['html', 'htm'].includes(extension)) markupComments(source, 0, source.length, comments);
  else if (['css', 'scss', 'sass', 'less'].includes(extension)) styleComments(source, 0, source.length, comments, extension !== 'css');
  else if (['ts', 'mts', 'cts', 'js', 'mjs', 'cjs', 'tsx', 'jsx'].includes(extension)) scriptComments(source, 0, source.length, comments, { jsx: ['tsx', 'jsx'].includes(extension) });
  else return [];
  const directives = [];
  for (const comment of comments) {
    const text = source.slice(comment.start, comment.end);
    if (/[\r\n]/.test(text)) continue;
    const lineStart = source.lastIndexOf('\n', comment.start - 1) + 1;
    const nextLine = source.indexOf('\n', comment.end);
    const lineEnd = nextLine < 0 ? source.length : nextLine;
    if (source.slice(lineStart, comment.start).trim() || source.slice(comment.end, lineEnd).trim()) continue;
    const body = comment.syntax === 'markup' ? text.slice(4, -3).trim()
      : text.startsWith('//') ? text.slice(2).trim() : text.slice(2, -2).trim();
    const matched = /^#(ifdef|ifndef|else|endif|elif|if)(?=\s|$)(.*)$/.exec(body);
    if (matched) directives.push({ start: lineStart, kind: matched[1], expression: matched[2].trim() });
  }
  return directives.sort((left, right) => left.start - right.start);
}

/** Remove inactive text before Vue/TS/Sass/import resolution, retaining original line numbers. */
export function preprocessConditional(source, { filename = 'source.ts', context } = {}) {
  if (typeof source !== 'string') throw new TypeError('[Mizar conditional compilation] source must be a string.');
  if (!mayHaveConditionalDirectives(source)) return null;
  const directives = commentDirectives(source, filename);
  if (!directives.length) return null;
  if (!context?.flags) throw new TypeError('[Mizar conditional compilation] A context from createConditionalContext is required.');
  const output = new MagicString(source);
  const stack = [];
  let active = true;
  let offset = 0;
  let line = 1;
  let directiveIndex = 0;
  while (offset < source.length) {
    const newline = source.indexOf('\n', offset);
    const end = newline < 0 ? source.length : newline;
    const contentEnd = end > offset && source[end - 1] === '\r' ? end - 1 : end;
    const directive = directives[directiveIndex]?.start === offset ? directives[directiveIndex++] : undefined;
    if (directive) {
      const { kind, expression } = directive;
      if (kind === 'ifdef' || kind === 'ifndef') {
        let selected = evaluateExpression(expression, context, filename, line);
        if (kind === 'ifndef') selected = !selected;
        stack.push({ parentActive: active, selected, hasElse: false, line });
        active = active && selected;
      } else if (kind === 'else') {
        if (expression) throw failure(filename, line, '#else does not accept a condition.');
        const frame = stack.at(-1);
        if (!frame) throw failure(filename, line, '#else has no matching #ifdef or #ifndef.');
        if (frame.hasElse) throw failure(filename, line, 'Only one #else is allowed in each conditional block.');
        frame.hasElse = true; active = frame.parentActive && !frame.selected;
      } else if (kind === 'endif') {
        if (expression) throw failure(filename, line, '#endif does not accept a condition.');
        const frame = stack.pop();
        if (!frame) throw failure(filename, line, '#endif has no matching #ifdef or #ifndef.');
        active = frame.parentActive;
      } else throw failure(filename, line, `Unsupported directive #${kind}; use #ifdef or #ifndef with #else.`);
      output.remove(offset, contentEnd);
    } else if (!active) output.remove(offset, contentEnd);
    offset = newline < 0 ? source.length : newline + 1; line++;
  }
  if (stack.length) throw failure(filename, stack.at(-1).line, 'Conditional block is missing #endif.');
  return { code: output.toString(), map: output.generateMap({ source: filename.split('?')[0], includeContent: true, hires: true }) };
}
