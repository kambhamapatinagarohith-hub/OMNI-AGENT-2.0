export type CodeTokenType =
  | 'plain'
  | 'keyword'
  | 'string'
  | 'comment'
  | 'number'
  | 'type'
  | 'function'
  | 'operator'
  | 'property'
  | 'punctuation'
  | 'tag'
  | 'attr';

export interface CodeToken {
  type: CodeTokenType;
  value: string;
}

const COMMON_KEYWORDS = new Set([
  'as',
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'def',
  'del',
  'delete',
  'do',
  'elif',
  'else',
  'enum',
  'except',
  'export',
  'extends',
  'false',
  'finally',
  'fn',
  'for',
  'from',
  'func',
  'function',
  'global',
  'if',
  'impl',
  'import',
  'in',
  'instanceof',
  'interface',
  'is',
  'lambda',
  'let',
  'match',
  'mut',
  'new',
  'nil',
  'none',
  'None',
  'not',
  'null',
  'or',
  'and',
  'package',
  'pass',
  'private',
  'protected',
  'pub',
  'public',
  'raise',
  'readonly',
  'return',
  'self',
  'static',
  'struct',
  'super',
  'switch',
  'this',
  'throw',
  'throws',
  'trait',
  'true',
  'True',
  'False',
  'try',
  'type',
  'typeof',
  'undefined',
  'use',
  'using',
  'val',
  'var',
  'void',
  'while',
  'with',
  'yield',
]);

const SQL_KEYWORDS = new Set([
  'ADD',
  'ALL',
  'ALTER',
  'AND',
  'AS',
  'ASC',
  'BETWEEN',
  'BY',
  'CASE',
  'CREATE',
  'CROSS',
  'DEFAULT',
  'DELETE',
  'DESC',
  'DISTINCT',
  'DROP',
  'ELSE',
  'END',
  'EXISTS',
  'FROM',
  'FULL',
  'GROUP',
  'HAVING',
  'IN',
  'INDEX',
  'INNER',
  'INSERT',
  'INTO',
  'IS',
  'JOIN',
  'KEY',
  'LEFT',
  'LIKE',
  'LIMIT',
  'NOT',
  'NULL',
  'OFFSET',
  'ON',
  'OR',
  'ORDER',
  'OUTER',
  'PRIMARY',
  'RETURNING',
  'RIGHT',
  'SELECT',
  'SET',
  'TABLE',
  'THEN',
  'UNION',
  'UNIQUE',
  'UPDATE',
  'VALUES',
  'WHEN',
  'WHERE',
  'WITH',
]);

const BASH_KEYWORDS = new Set([
  'if',
  'then',
  'else',
  'elif',
  'fi',
  'for',
  'in',
  'do',
  'done',
  'while',
  'until',
  'case',
  'esac',
  'function',
  'export',
  'local',
  'readonly',
  'return',
  'exit',
  'echo',
  'printf',
  'cd',
  'curl',
  'grep',
  'sed',
  'awk',
  'npm',
  'npx',
  'node',
  'git',
  'docker',
  'sudo',
]);

const BUILTIN_TYPES = new Set([
  'Array',
  'Boolean',
  'Buffer',
  'Date',
  'Error',
  'Map',
  'Math',
  'Number',
  'Object',
  'Promise',
  'Record',
  'RegExp',
  'Set',
  'String',
  'Symbol',
  'Uint8Array',
  'unknown',
  'never',
  'any',
  'string',
  'number',
  'boolean',
  'bigint',
  'object',
  'int',
  'float',
  'str',
  'bool',
  'list',
  'dict',
  'tuple',
  'Vec',
  'Option',
  'Result',
  'usize',
  'i32',
  'i64',
  'u32',
  'u64',
]);

export function normalizeCodeLanguage(language?: string): string {
  const clean = (language || '').trim().toLowerCase();
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'tsx',
    js: 'javascript',
    jsx: 'jsx',
    mjs: 'javascript',
    cjs: 'javascript',
    py: 'python',
    python3: 'python',
    sh: 'bash',
    shell: 'bash',
    zsh: 'bash',
    yml: 'yaml',
    xml: 'html',
    svg: 'html',
    scss: 'css',
    less: 'css',
    md: 'markdown',
    postgres: 'sql',
    postgresql: 'sql',
    mysql: 'sql',
    sqlite: 'sql',
    rs: 'rust',
    golang: 'go',
  };
  return map[clean] || clean || 'text';
}

function pushToken(tokens: CodeToken[], type: CodeTokenType, value: string): void {
  if (!value) return;
  const prev = tokens[tokens.length - 1];
  if (prev && prev.type === type) {
    prev.value += value;
  } else {
    tokens.push({ type, value });
  }
}

/**
 * Pure, XSS-safe tokenizer for fenced code blocks.
 * Emits typed tokens rendered via React text nodes rather than HTML injection.
 */
export function tokenizeCode(code: string, rawLanguage?: string): CodeToken[] {
  const source = typeof code === 'string' ? code : '';
  if (!source) return [];

  const lang = normalizeCodeLanguage(rawLanguage);
  if (lang === 'text' || lang === 'plain' || lang === 'txt') {
    return [{ type: 'plain', value: source }];
  }

  const tokens: CodeToken[] = [];
  const len = source.length;
  let i = 0;

  const isHashCommentLang =
    lang === 'python' || lang === 'bash' || lang === 'yaml' || lang === 'toml' || lang === 'ruby';
  const isSql = lang === 'sql';
  const isMarkup = lang === 'html';
  const isJson = lang === 'json';

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1] ?? '';

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      let j = i + 1;
      while (j < len && (source[j] === ' ' || source[j] === '\t' || source[j] === '\n' || source[j] === '\r')) {
        j++;
      }
      pushToken(tokens, 'plain', source.slice(i, j));
      i = j;
      continue;
    }

    // HTML comments <!-- ... -->
    if (isMarkup && source.startsWith('<!--', i)) {
      const end = source.indexOf('-->', i + 4);
      const stop = end === -1 ? len : end + 3;
      pushToken(tokens, 'comment', source.slice(i, stop));
      i = stop;
      continue;
    }

    // Line comments // or -- or #
    if (
      (!isJson && ch === '/' && next === '/') ||
      (isSql && ch === '-' && next === '-') ||
      (isHashCommentLang && ch === '#')
    ) {
      const end = source.indexOf('\n', i);
      const stop = end === -1 ? len : end;
      pushToken(tokens, 'comment', source.slice(i, stop));
      i = stop;
      continue;
    }

    // Block comments /* ... */
    if (!isJson && ch === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end === -1 ? len : end + 2;
      pushToken(tokens, 'comment', source.slice(i, stop));
      i = stop;
      continue;
    }

    // Strings: ', ", ` (plus Python triple quotes)
    if (ch === '"' || ch === "'" || (ch === '`' && !isJson && !isSql)) {
      const triple =
        lang === 'python' &&
        (ch === '"' || ch === "'") &&
        source.slice(i, i + 3) === ch.repeat(3);
      let j = i + (triple ? 3 : 1);
      while (j < len) {
        if (source[j] === '\\') {
          j += 2;
          continue;
        }
        if (triple) {
          if (source.slice(j, j + 3) === ch.repeat(3)) {
            j += 3;
            break;
          }
        } else if (source[j] === ch) {
          j++;
          break;
        } else if (source[j] === '\n' && ch !== '`') {
          break;
        }
        j++;
      }
      const rawStr = source.slice(i, j);
      // JSON property keys: "..." followed by optional whitespace and ':'
      if (isJson && ch === '"') {
        let k = j;
        while (k < len && (source[k] === ' ' || source[k] === '\t')) k++;
        if (source[k] === ':') {
          pushToken(tokens, 'property', rawStr);
          i = j;
          continue;
        }
      }
      pushToken(tokens, 'string', rawStr);
      i = j;
      continue;
    }

    // HTML / JSX tags
    if ((isMarkup || lang === 'tsx' || lang === 'jsx') && ch === '<' && /[A-Za-z!/]/.test(next)) {
      let j = i + 1;
      if (source[j] === '/') j++;
      const nameStart = j;
      while (j < len && /[A-Za-z0-9_.:-]/.test(source[j])) j++;
      if (j > nameStart) {
        pushToken(tokens, 'punctuation', source.slice(i, nameStart));
        pushToken(tokens, 'tag', source.slice(nameStart, j));
        i = j;
        continue;
      }
    }

    // CSS hex colors or properties (#fff / --var)
    if (lang === 'css' && ch === '#' && /[0-9a-fA-F]/.test(next)) {
      let j = i + 1;
      while (j < len && /[0-9a-fA-F]/.test(source[j])) j++;
      pushToken(tokens, 'number', source.slice(i, j));
      i = j;
      continue;
    }

    // Numbers (hex, binary, float, int)
    if (/[0-9]/.test(ch)) {
      let j = i + 1;
      while (j < len && /[0-9a-fA-FxXbBoO_.]/.test(source[j])) j++;
      pushToken(tokens, 'number', source.slice(i, j));
      i = j;
      continue;
    }

    // Identifiers, keywords, types, functions
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < len && /[A-Za-z0-9_$-]/.test(source[j])) {
        if (source[j] === '-' && lang !== 'css' && lang !== 'html' && lang !== 'yaml') break;
        j++;
      }
      const word = source.slice(i, j);

      // Look ahead for '(' or ':'
      let k = j;
      while (k < len && (source[k] === ' ' || source[k] === '\t')) k++;
      const after = source[k] ?? '';

      if (lang === 'yaml' && after === ':') {
        pushToken(tokens, 'property', word);
      } else if (isSql && SQL_KEYWORDS.has(word.toUpperCase())) {
        pushToken(tokens, 'keyword', word);
      } else if (lang === 'bash' && (BASH_KEYWORDS.has(word) || word.startsWith('$'))) {
        pushToken(tokens, word.startsWith('$') ? 'property' : 'keyword', word);
      } else if (COMMON_KEYWORDS.has(word)) {
        pushToken(tokens, 'keyword', word);
      } else if (BUILTIN_TYPES.has(word) || /^[A-Z][A-Za-z0-9_]*$/.test(word)) {
        pushToken(tokens, after === '(' && word[0] === word[0].toLowerCase() ? 'function' : 'type', word);
      } else if (after === '(') {
        pushToken(tokens, 'function', word);
      } else if (lang === 'css' && after === ':') {
        pushToken(tokens, 'property', word);
      } else if (
        tokens.length > 0 &&
        tokens[tokens.length - 1].type === 'punctuation' &&
        tokens[tokens.length - 1].value.endsWith('.')
      ) {
        pushToken(tokens, 'property', word);
      } else {
        pushToken(tokens, 'plain', word);
      }
      i = j;
      continue;
    }

    // Multi-char operators
    if ('=!<>+-*/%&|^~?:'.includes(ch)) {
      let j = i + 1;
      while (j < len && '=!<>+-*/%&|^~?:'.includes(source[j]) && j - i < 3) j++;
      pushToken(tokens, 'operator', source.slice(i, j));
      i = j;
      continue;
    }

    // Punctuation
    if ('{}[]().,;'.includes(ch)) {
      pushToken(tokens, 'punctuation', ch);
      i++;
      continue;
    }

    pushToken(tokens, 'plain', ch);
    i++;
  }

  return tokens;
}

export function getCodeTokenClass(type: CodeTokenType): string {
  switch (type) {
    case 'keyword':
      return 'omni-code-keyword';
    case 'string':
      return 'omni-code-string';
    case 'comment':
      return 'omni-code-comment';
    case 'number':
      return 'omni-code-number';
    case 'type':
      return 'omni-code-type';
    case 'function':
      return 'omni-code-function';
    case 'operator':
      return 'omni-code-operator';
    case 'property':
      return 'omni-code-property';
    case 'punctuation':
      return 'omni-code-punctuation';
    case 'tag':
      return 'omni-code-tag';
    case 'attr':
      return 'omni-code-attr';
    default:
      return '';
  }
}
