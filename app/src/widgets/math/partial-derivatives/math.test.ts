import { describe, expect, it } from 'vitest'
import { axisScale, clampPoint, nearbyPoints, PRESETS, sampleTrace, selectSlice, surfacePoint, tangentSegment } from './math'

describe('partial derivative presets', () => {
  it.each(PRESETS)('matches finite differences for $label', ({ domain, expressions }) => {
    const f = expressions.f.evaluate
    const h = 0.0002
    let seed = 82139
    const sample = (min: number, max: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return min + h + seed / 2 ** 32 * (max - min - 2 * h)
    }
    for (let i = 0; i < 24; i++) {
      const x = sample(...domain.x)
      const y = sample(...domain.y)
      const middle = f(x, y)
      expect(expressions.fx.evaluate(x, y)).toBeCloseTo((f(x + h, y) - f(x - h, y)) / (2 * h), 6)
      expect(expressions.fy.evaluate(x, y)).toBeCloseTo((f(x, y + h) - f(x, y - h)) / (2 * h), 6)
      expect(expressions.fxx.evaluate(x, y)).toBeCloseTo((f(x + h, y) - 2 * middle + f(x - h, y)) / (h * h), 5)
      expect(expressions.fyy.evaluate(x, y)).toBeCloseTo((f(x, y + h) - 2 * middle + f(x, y - h)) / (h * h), 5)
      const mixed = f(x + h, y + h) - f(x + h, y - h) - f(x - h, y + h) + f(x - h, y - h)
      expect(expressions.fxy.evaluate(x, y)).toBeCloseTo(mixed / (4 * h * h), 5)
    }
  })

  it('keeps the teaching examples exact', () => {
    const [paraboloid, saddle, , , product, quadraticProduct] = PRESETS
    expect(paraboloid.expressions.fxx.evaluate(0, 0)).toBe(2)
    expect(saddle.expressions.fyy.evaluate(1, 1)).toBe(-2)
    expect(saddle.expressions.fxy.evaluate(1, 1)).toBe(0)
    expect(product.expressions.fxy.evaluate(1, 1)).toBe(1)
    expect(quadraticProduct.expressions.fxy.evaluate(-1.5, 1)).toBe(-3)
  })
})

describe('active slice and tangent', () => {
  it('uses the x slope surface sliced along y for the mixed partial', () => {
    expect(selectSlice('fxy', false)).toEqual({ surface: 'fx', axis: 'y', slope: 'fxy', nearbyAxis: null })
    expect(selectSlice('fxy', true)).toEqual({ surface: 'f', axis: 'x', slope: 'fx', nearbyAxis: 'y' })
    expect(selectSlice('fyy', false)).toEqual({ surface: 'fy', axis: 'y', slope: 'fyy', nearbyAxis: null })
  })

  it('includes the exact selected point once, even when it lands on the sample grid', () => {
    const preset = PRESETS[5]
    const slice = selectSlice('fxy', false)
    for (const y of [-2, -0.7, 0, 0.333, 2]) {
      const point = { x: 0.73, y }
      const trace = sampleTrace(preset, slice, point)
      expect(trace.filter(vertex => vertex[1] === point.y)).toEqual([surfacePoint(preset, 'fx', point)])
      expect(trace.every(vertex => vertex[0] === point.x)).toBe(true)
      expect(trace.at(0)?.[1]).toBe(-2)
      expect(trace.at(-1)?.[1]).toBe(2)
    }
  })

  it('anchors a steep tangent in the slice and gives it a fixed displayed length', () => {
    const preset = PRESETS[5]
    const point = { x: 1.3, y: 1.5 }
    const slice = selectSlice('fx', false)
    const [start, end] = tangentSegment(preset, slice, point)
    const [sx, , sz] = axisScale(preset)
    expect(start[1]).toBe(point.y)
    expect(end[1]).toBe(point.y)
    expect(Math.hypot((end[0] - start[0]) * sx, (end[2] - start[2]) * sz)).toBeCloseTo(2.8)
    const anchor = surfacePoint(preset, 'f', point)
    const slope = preset.expressions.fx.evaluate(point.x, point.y)
    expect(start[2]).toBeCloseTo(anchor[2] + slope * (start[0] - point.x))
    expect(end[2]).toBeCloseTo(anchor[2] + slope * (end[0] - point.x))
  })

  it('clips a tangent at the corner and keeps nearby mixed-slope anchors within bounds', () => {
    const preset = PRESETS[5]
    const boundary = { x: 2, y: 2 }
    const slice = selectSlice('fxy', true)
    const [start, end] = tangentSegment(preset, slice, boundary)
    expect(end).toEqual(surfacePoint(preset, 'f', boundary))
    expect(start[0]).toBeLessThan(2)
    expect(start[2]).toBeGreaterThanOrEqual(preset.height[0])
    expect(nearbyPoints(boundary, 'y', preset.domain.y)).toEqual([{ x: 2, y: 1.04 }, { x: 2, y: 1.52 }])
    expect(clampPoint(preset, { x: 2.7, y: -2.4 })).toEqual({ x: 2, y: -2 })
  })

  it('clips steep tangents against the height bounds when needed', () => {
    const preset = { ...PRESETS[4], height: [-0.1, 0.1] as const }
    const point = { x: 0, y: 2 }
    const [start, end] = tangentSegment(preset, selectSlice('fx', false), point, 100)
    expect(start).toEqual([-0.05, 2, -0.1])
    expect(end).toEqual([0.05, 2, 0.1])
  })
})
