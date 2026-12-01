// WoW serializes strings, numbers, booleans and table constructors. Read only
// that data grammar, including implicit array indices and WoW's index comments.
export type LuaValue = string | number | boolean | null | LuaTable
export interface LuaTable { [key: string]: LuaValue }

export function readCharacterTable(source: string): LuaTable {
  let pos = 0
  const trivia = /(?:\s+|--[^\r\n]*)*/y
  const identifier = /[A-Za-z_]\w*/y
  const numeric = /-?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?/y
  const bad = (): never => { throw Error('Incomplete or invalid Goblin BI save. Waiting for a complete write.') }
  function match(re: RegExp) {
    re.lastIndex = pos
    const result = re.exec(source)
    if (result) pos = re.lastIndex
    return result?.[0]
  }
  function eat(s: string) {
    match(trivia)
    if (!source.startsWith(s, pos)) return false
    pos += s.length
    return true
  }
  function string(): string {
    const quote = source[pos++]
    let value = ''
    while (pos < source.length) {
      const ch = source[pos++]
      if (ch === quote) return value
      if (ch !== '\\') { value += ch; continue }
      const escaped = source[pos++]
      if (!escaped) return bad()
      if (/\d/.test(escaped)) {
        let digits = escaped
        while (digits.length < 3 && /\d/.test(source[pos] ?? '')) digits += source[pos++]
        value += String.fromCharCode(Number(digits))
      } else {
        const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', a: '\x07', v: '\v' }
        value += escapes[escaped] ?? escaped
      }
    }
    return bad()
  }
  function read(depth: number): LuaValue {
    if (depth > 32) return bad()
    if (eat('{')) {
      const table: LuaTable = Object.create(null)
      let next = 1
      while (!eat('}')) {
        let key: string
        if (eat('[')) {
          const index = read(depth + 1)
          if ((typeof index !== 'number' && typeof index !== 'string') || !eat(']') || !eat('=')) return bad()
          key = String(index)
        } else {
          const start = pos
          const field = match(identifier)
          if (field && eat('=')) key = field
          else { pos = start; key = String(next++) }
        }
        if (Object.hasOwn(table, key)) return bad()
        table[key] = read(depth + 1)
        if (!eat(',') && !eat(';')) {
          if (!eat('}')) return bad()
          break
        }
      }
      return table
    }
    if (source[pos] === '"' || source[pos] === "'") return string()
    const number = match(numeric)
    if (number && Number.isFinite(Number(number))) return Number(number)
    switch (match(identifier)) {
      case 'true': return true
      case 'false': return false
      case 'nil': return null
      default: return bad()
    }
  }
  if (!eat('GoblinBICharacter') || !eat('=')) return bad()
  const data = read(0)
  eat(';')
  match(trivia)
  if (pos !== source.length || !data || typeof data !== 'object') return bad()
  return data
}
