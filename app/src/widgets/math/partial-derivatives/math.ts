import { clamp } from '../../../utils/format'

type Axis = 'x' | 'y'
type Range = readonly [number, number]
type Surface = 'f' | 'fx' | 'fy'
type Mode = 'fx' | 'fy' | 'fxx' | 'fyy' | 'fxy'
export type Point = Record<Axis, number>
export type Vertex = [x: number, y: number, z: number]

type Expression = {
  tex: string
  evaluate: (x: number, y: number) => number
}

export type Preset = {
  id: string
  label: string
  domain: Record<Axis, Range>
  height: Range
  step: number
  expressions: Record<'f' | Mode, Expression>
}

function expression(tex: string, evaluate: Expression['evaluate']): Expression {
  return { tex, evaluate }
}

function preset(id: string, label: string, limit: number, height: Range, expressions: Preset['expressions']): Preset {
  return { id, label, domain: { x: [-limit, limit], y: [-limit, limit] }, height, step: 0.05, expressions }
}

const gaussian = (x: number, y: number) => Math.exp(-(x * x + y * y))

export const PRESETS = [
  preset('paraboloid', 'Paraboloid', 2, [-5, 9], {
    f: expression('x^2+y^2', (x, y) => x * x + y * y),
    fx: expression('2x', x => 2 * x),
    fy: expression('2y', (_, y) => 2 * y),
    fxx: expression('2', () => 2),
    fyy: expression('2', () => 2),
    fxy: expression('0', () => 0),
  }),
  preset('saddle', 'Saddle', 2, [-5, 5], {
    f: expression('x^2-y^2', (x, y) => x * x - y * y),
    fx: expression('2x', x => 2 * x),
    fy: expression('-2y', (_, y) => -2 * y),
    fxx: expression('2', () => 2),
    fyy: expression('-2', () => -2),
    fxy: expression('0', () => 0),
  }),
  preset('wave', 'Wave', 3, [-1.2, 1.2], {
    f: expression(String.raw`\sin x\cos y`, (x, y) => Math.sin(x) * Math.cos(y)),
    fx: expression(String.raw`\cos x\cos y`, (x, y) => Math.cos(x) * Math.cos(y)),
    fy: expression(String.raw`-\sin x\sin y`, (x, y) => -Math.sin(x) * Math.sin(y)),
    fxx: expression(String.raw`-\sin x\cos y`, (x, y) => -Math.sin(x) * Math.cos(y)),
    fyy: expression(String.raw`-\sin x\cos y`, (x, y) => -Math.sin(x) * Math.cos(y)),
    fxy: expression(String.raw`-\cos x\sin y`, (x, y) => -Math.cos(x) * Math.sin(y)),
  }),
  preset('gaussian', 'Gaussian Hill', 2, [-1.2, 1.2], {
    f: expression('e^{-(x^2+y^2)}', gaussian),
    fx: expression('-2xe^{-(x^2+y^2)}', (x, y) => -2 * x * gaussian(x, y)),
    fy: expression('-2ye^{-(x^2+y^2)}', (x, y) => -2 * y * gaussian(x, y)),
    fxx: expression('(4x^2-2)e^{-(x^2+y^2)}', (x, y) => (4 * x * x - 2) * gaussian(x, y)),
    fyy: expression('(4y^2-2)e^{-(x^2+y^2)}', (x, y) => (4 * y * y - 2) * gaussian(x, y)),
    fxy: expression('4xye^{-(x^2+y^2)}', (x, y) => 4 * x * y * gaussian(x, y)),
  }),
  preset('product', 'Product', 2, [-5, 5], {
    f: expression('xy', (x, y) => x * y),
    fx: expression('y', (_, y) => y),
    fy: expression('x', x => x),
    fxx: expression('0', () => 0),
    fyy: expression('0', () => 0),
    fxy: expression('1', () => 1),
  }),
  preset('quadratic-product', 'Quadratic Product', 2, [-9, 9], {
    f: expression('x^2y', (x, y) => x * x * y),
    fx: expression('2xy', (x, y) => 2 * x * y),
    fy: expression('x^2', x => x * x),
    fxx: expression('2y', (_, y) => 2 * y),
    fyy: expression('0', () => 0),
    fxy: expression('2x', x => 2 * x),
  }),
]

export const MODES = {
  fx: { label: 'First partial in x', tex: String.raw`\frac{\partial f}{\partial x}`, firstAxis: 'x', changeAxis: 'x', surface: 'f' },
  fy: { label: 'First partial in y', tex: String.raw`\frac{\partial f}{\partial y}`, firstAxis: 'y', changeAxis: 'y', surface: 'f' },
  fxx: { label: 'Second partial in x', tex: String.raw`\frac{\partial^2 f}{\partial x^2}`, firstAxis: 'x', changeAxis: 'x', surface: 'fx' },
  fyy: { label: 'Second partial in y', tex: String.raw`\frac{\partial^2 f}{\partial y^2}`, firstAxis: 'y', changeAxis: 'y', surface: 'fy' },
  fxy: { label: 'Mixed partial, x then y', tex: String.raw`\frac{\partial^2 f}{\partial y\,\partial x}`, firstAxis: 'x', changeAxis: 'y', surface: 'fx' },
} as const satisfies Record<Mode, { label: string; tex: string; firstAxis: Axis; changeAxis: Axis; surface: Surface }>

export const SURFACE_TEX = { f: 'f', fx: 'f_x', fy: 'f_y' }

export type Slice = { surface: Surface; axis: Axis; slope: Mode; nearbyAxis: Axis | null }

export function selectSlice(mode: Mode, showOriginal: boolean): Slice {
  const { firstAxis, changeAxis, surface } = MODES[mode]
  if (surface !== 'f' && !showOriginal) return { surface, axis: changeAxis, slope: mode, nearbyAxis: null }
  const slope = firstAxis === 'x' ? 'fx' : 'fy'
  return { surface: 'f', axis: firstAxis, slope, nearbyAxis: surface === 'f' ? null : changeAxis }
}

export function surfacePoint(preset: Preset, surface: Surface, { x, y }: Point): Vertex {
  return [x, y, preset.expressions[surface].evaluate(x, y)]
}

export function sampleTrace(preset: Preset, slice: Slice, point: Point, steps = 160): Vertex[] {
  const [min, max] = preset.domain[slice.axis]
  const coordinates = Array.from({ length: steps + 1 }, (_, index) => min + index / steps * (max - min))
  // Insert the exact coordinate without duplicating a sample at the same position.
  const index = coordinates.findIndex(value => value >= point[slice.axis] - 1e-10)
  coordinates.splice(index, Number(Math.abs(coordinates[index] - point[slice.axis]) < 1e-10), point[slice.axis])
  return coordinates.map(value => surfacePoint(preset, slice.surface, { ...point, [slice.axis]: value }))
}

export function nearbyPoints(point: Point, axis: Axis, [min, max]: Range): Point[] {
  const step = (max - min) * 0.12
  const delta = point[axis] < min + step ? [step, 2 * step]
    : point[axis] > max - step ? [-2 * step, -step]
    : [-step, step]
  return delta.map(offset => ({ ...point, [axis]: point[axis] + offset }))
}

export function axisScale(preset: Preset): Vertex {
  const { x, y } = preset.domain
  return [8 / (x[1] - x[0]), 8 / (y[1] - y[0]), 5 / (preset.height[1] - preset.height[0])]
}

export function tangentSegment(preset: Preset, slice: Slice, point: Point, length = 2.8): [Vertex, Vertex] {
  const anchor = surfacePoint(preset, slice.surface, point)
  const slope = preset.expressions[slice.slope].evaluate(point.x, point.y)
  const axis = slice.axis === 'x' ? 0 : 1
  const scale = axisScale(preset)
  const halfSpan = length / (2 * Math.hypot(scale[axis], slope * scale[2]))
  const domain = preset.domain[slice.axis]
  let start = Math.max(-halfSpan, domain[0] - anchor[axis])
  let end = Math.min(halfSpan, domain[1] - anchor[axis])
  if (slope !== 0) {
    const low = (preset.height[0] - anchor[2]) / slope
    const high = (preset.height[1] - anchor[2]) / slope
    start = Math.max(start, Math.min(low, high))
    end = Math.min(end, Math.max(low, high))
  }
  const endpoint = (t: number): Vertex => {
    const vertex: Vertex = [...anchor]
    vertex[axis] += t
    vertex[2] += t * slope
    return vertex
  }
  return [endpoint(start), endpoint(end)]
}

export function clampPoint(preset: Preset, point: Point): Point {
  return { x: clamp(point.x, ...preset.domain.x), y: clamp(point.y, ...preset.domain.y) }
}
