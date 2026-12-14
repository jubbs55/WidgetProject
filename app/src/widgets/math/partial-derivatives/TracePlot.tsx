import { useId } from 'react'
import { createPlane, curvePath, niceStep } from '../../../utils/plane'
import { formatNumber } from '../../../utils/format'
import { Tex } from '../../../components/tex'
import { surfacePoint, tangentSegment } from './math'
import type { PlotState } from './scene'

export default function TracePlot({ preset, slice, point, trace, layers }: PlotState) {
  const id = useId()
  const [xMin, xMax] = preset.domain[slice.axis]
  const [yMin, yMax] = preset.height
  const plot = createPlane({
    width: 480, height: 260, margin: { top: 18, right: 20, bottom: 37, left: 48 },
    xMin, xMax, yMin, yMax, xStep: niceStep(xMax - xMin, 6), yStep: niceStep(yMax - yMin, 5),
  })
  const axis = slice.axis === 'x' ? 0 : 1
  const fixedAxis = slice.axis === 'x' ? 'y' : 'x'
  const project = (vertex: [number, number, number]) => ({ x: vertex[axis], y: vertex[2] })
  const anchor = project(surfacePoint(preset, slice.surface, point))
  const tangent = tangentSegment(preset, slice, point).map(project)
  const { left, top } = plot.margin
  const right = left + plot.plotWidth
  const bottom = top + plot.plotHeight

  return (
    <figure id="pd-trace-view" className={`pd-trace pd-direction--${slice.axis}`}>
      <figcaption>
        2D trace at <Tex tex={`${fixedAxis} = ${formatNumber(point[fixedAxis], 2)}`} />
      </figcaption>
      <svg role="img" aria-labelledby={`${id}-title`} viewBox={`0 0 ${plot.width} ${plot.height}`}>
        <title id={`${id}-title`}>{`Height versus ${slice.axis} with ${fixedAxis} held at ${point[fixedAxis]}`}</title>
        <defs><clipPath id={id}><rect x={left} y={top} width={plot.plotWidth} height={plot.plotHeight} /></clipPath></defs>
        {layers.axes && (
          <g className="pd-trace-grid">
            {plot.xTicks.map(value => (
              <g key={value}>
                <line x1={plot.mapX(value)} y1={top} x2={plot.mapX(value)} y2={bottom} />
                <text x={plot.mapX(value)} y={bottom + 17} textAnchor="middle">{formatNumber(value, 2)}</text>
              </g>
            ))}
            {plot.yTicks.map(value => (
              <g key={value}>
                <line x1={left} y1={plot.mapY(value)} x2={right} y2={plot.mapY(value)} />
                <text x={left - 9} y={plot.mapY(value)} dy=".33em" textAnchor="end">{formatNumber(value, 2)}</text>
              </g>
            ))}
            <text x={(left + right) / 2} y={plot.height - 3} textAnchor="middle">{slice.axis}</text>
            <text x={12} y={(top + bottom) / 2}>z</text>
          </g>
        )}
        <g clipPath={`url(#${id})`}>
          {layers.trace && <path className="pd-trace-curve" d={curvePath(trace.map(project), plot)} />}
          {layers.tangent && <path className="pd-trace-tangent" d={curvePath(tangent, plot)} />}
        </g>
        <circle className="pd-trace-point" cx={plot.mapX(anchor.x)} cy={plot.mapY(anchor.y)} r="5" />
      </svg>
    </figure>
  )
}
