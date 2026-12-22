// Exact arithmetic with a tiny parser: numbers, + - * / % ^, brackets and a few functions. Never eval().
const FUNCS: Record<string, (n: number) => number> = {
  sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, log: Math.log10, ln: Math.log,
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
}

export function calculate(source: string): number {
  const text = source.replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/×/g, '*').replace(/÷/g, '/').replace(/\*\*/g, '^').toLowerCase()
  const tokens = text.match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[a-z]+|[-+*/%^()]|\S/g) ?? []
  let i = 0
  const fail = (): never => { throw new Error(`Not a calculation: "${source.slice(0, 60)}"`) }

  const atom = (): number => {
    const t = tokens[i++]
    if (t === undefined) return fail()
    if (/^[\d.]/.test(t)) return Number(t)
    if (t === '(') { const v = sum(); if (tokens[i++] !== ')') fail(); return v }
    if (t === 'pi') return Math.PI
    if (Object.hasOwn(FUNCS, t) && tokens[i] === '(') return FUNCS[t](atom())
    return fail()
  }
  const power = (): number => { const base = atom(); if (tokens[i] !== '^') return base; i++; return base ** unary() }
  const unary = (): number => {
    if (tokens[i] === '-') { i++; return -unary() }
    if (tokens[i] === '+') { i++; return unary() }
    return power()
  }
  const product = (): number => {
    let v = unary()
    for (;;) {
      const op = tokens[i]
      if (op !== '*' && op !== '/' && op !== '%') return v
      i++
      const r = unary()
      v = op === '*' ? v * r : op === '/' ? v / r : v % r
    }
  }
  const sum = (): number => {
    let v = product()
    while (tokens[i] === '+' || tokens[i] === '-') v = tokens[i++] === '+' ? v + product() : v - product()
    return v
  }
  const v = sum()
  if (i !== tokens.length || !Number.isFinite(v)) fail()
  return Number(v.toPrecision(14)) // 0.1 + 0.2 is 0.3
}
